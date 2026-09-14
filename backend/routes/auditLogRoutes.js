import express from 'express';
import AuditLog from '../models/AuditLog.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';

const router = express.Router();

// Master Admin only routes
router.use(protect, requireRole(['master_admin']));

// @route GET /audit-log (Grouped day-by-day)
router.get('/', async (req, res) => {
  try {
    const { day, siteId } = req.query;
    let filter = {};

    if (day) filter.day = day;
    if (siteId) filter.siteId = siteId;

    const logs = await AuditLog.find(filter)
      .populate('performedBy', 'name email role')
      .populate('siteId', 'name location')
      .sort({ timestamp: -1 });

    // Group logs by Day
    const groupedByDay = logs.reduce((acc, log) => {
      const dayKey = log.day || 'Day 1';
      if (!acc[dayKey]) {
        acc[dayKey] = [];
      }
      acc[dayKey].push(log);
      return acc;
    }, {});

    // List of distinct days available
    const availableDays = Object.keys(groupedByDay);

    return res.json({
      availableDays,
      groupedLogs: groupedByDay,
      allLogs: logs,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching audit logs', error: error.message });
  }
});

// @route PATCH /audit-log/:id (Master Admin edit audit log entry)
router.patch('/:id', async (req, res) => {
  try {
    const { details, reason } = req.body;
    if (!details) {
      return res.status(400).json({ message: 'Updated details content is required' });
    }

    const logItem = await AuditLog.findById(req.params.id);
    if (!logItem) {
      return res.status(404).json({ message: 'Audit log entry not found' });
    }

    const originalDetails = logItem.details;
    logItem.details = `${details} (Edited by Master Admin)`;
    logItem.isCorrected = true;
    await logItem.save();

    // Audit the editing of an audit log!
    await logAudit({
      user: req.user,
      action: 'UPDATE',
      targetType: 'AuditLog',
      targetId: logItem._id,
      siteId: logItem.siteId,
      details: `Master Admin edited Audit Log #${logItem._id}. Reason: '${reason || 'Correction'}'. Original: '${originalDetails}' -> New: '${details}'`,
      customDay: logItem.day,
    });

    return res.json({ message: 'Audit log corrected successfully', logItem });
  } catch (error) {
    return res.status(500).json({ message: 'Error editing audit log', error: error.message });
  }
});

// @route DELETE /audit-log/:id (Master Admin delete audit log entry)
router.delete('/:id', async (req, res) => {
  try {
    const logItem = await AuditLog.findById(req.params.id);
    if (!logItem) {
      return res.status(404).json({ message: 'Audit log entry not found' });
    }

    const deletedDetails = logItem.details;
    const deletedDay = logItem.day;
    const siteId = logItem.siteId;

    await AuditLog.findByIdAndDelete(req.params.id);

    // Audit the deletion of an audit log!
    await logAudit({
      user: req.user,
      action: 'DELETE',
      targetType: 'AuditLog',
      targetId: req.params.id,
      siteId,
      details: `Master Admin DELETED Audit Log entry #${req.params.id} ('${deletedDetails}')`,
      customDay: deletedDay,
    });

    return res.json({ message: 'Audit log entry deleted successfully' });
  } catch (error) {
    return res.status(500).json({ message: 'Error deleting audit log', error: error.message });
  }
});

export default router;

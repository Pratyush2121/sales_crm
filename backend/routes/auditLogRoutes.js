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

// Record corrections as new events so the original is retained.
router.patch('/:id', async (req, res) => {
  try {
    const { details, reason } = req.body;
    if (typeof details !== 'string' || !details.trim() || typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({ message: 'Correction details and reason are required' });
    }

    const original = await AuditLog.findById(req.params.id);
    if (!original) return res.status(404).json({ message: 'Audit log entry not found' });

    const logItem = await logAudit({
      user: req.user,
      action: 'UPDATE',
      targetType: 'AuditLog',
      targetId: original._id,
      siteId: original.siteId,
      details: 'Correction to audit entry ' + original.id + ': ' + details.trim() + ' (Reason: ' + reason.trim() + ')',
      required: true,
    });

    return res.json({ message: 'Audit correction recorded', logItem });
  } catch {
    return res.status(500).json({ message: 'Error recording audit correction' });
  }
});

export default router;

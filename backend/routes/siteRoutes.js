import mongoose from 'mongoose';
import express from 'express';
import Site from '../models/Site.js';
import PaymentPhase from '../models/PaymentPhase.js';
import User from '../models/User.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { requireSiteAccess } from '../middleware/siteScopeMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';
import { runTransaction } from '../utils/db.js';

const router = express.Router();

router.use(protect);

async function setSiteAssignee(site, field, role, id, session) {
  if (id === undefined) return;
  const assignee = id && mongoose.isObjectIdOrHexString(id)
    ? await User.findOne({ _id: id, role, isActive: true }).session(session)
    : null;
  if (id && !assignee) {
    const error = new Error('Select an active ' + role + ' for this site');
    error.status = 400;
    throw error;
  }

  site[field] = assignee?._id ?? null;
  await User.updateMany(
    { role, _id: { $ne: site[field] }, assignedSiteIds: site._id },
    { $pull: { assignedSiteIds: site._id } },
    { session }
  );
  if (assignee) {
    await User.updateOne({ _id: assignee._id }, { $addToSet: { assignedSiteIds: site._id } }, { session });
  }
}

// @route GET /sites
// Master Admin gets all sites, Supervisor & Admin get ONLY assigned sites
router.get('/', async (req, res) => {
  try {
    let filter = {};
    if (req.user.role !== 'master_admin') {
      filter = { _id: { $in: req.user.assignedSiteIds || [] } };
    }

    const sites = await Site.find(filter)
      .populate('assignedSupervisorId', 'name email')
      .populate('assignedAdminId', 'name email');

    return res.json(sites);
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching sites', error: error.message });
  }
});

// @route POST /sites (Master Admin only)
router.post('/', requireRole(['master_admin']), async (req, res) => {
  try {
    const { name, location, assignedSupervisorId, assignedAdminId, initialPaymentPhase } = req.body;
    if (!name || !location) {
      return res.status(400).json({ message: 'Site name and location are required' });
    }

    const newSite = await runTransaction(async session => {
      const site = new Site({
        name,
        location,
        currentPaymentPhase: initialPaymentPhase || 'Phase 1 - Initial Advance',
        createdBy: req.user._id,
      });
      await setSiteAssignee(site, 'assignedSupervisorId', 'supervisor', assignedSupervisorId, session);
      await setSiteAssignee(site, 'assignedAdminId', 'admin', assignedAdminId, session);
      await site.save({ session });

      await new PaymentPhase({
        siteId: site._id,
        phaseNumber: 1,
        phaseTitle: site.currentPaymentPhase,
        amount: 0,
        status: 'in_progress',
        setBy: req.user._id,
      }).save({ session });

      await logAudit({
        user: req.user, action: 'CREATE', targetType: 'Site', targetId: site._id, siteId: site._id,
        details: 'Created site ' + site.name,
        session,
      });
      return site;
    });

    return res.status(201).json(newSite);
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    return res.status(500).json({ message: 'Error creating site', error: error.message });
  }
});

// @route GET /sites/:id (Scoped)
router.get('/:id', requireSiteAccess(), async (req, res) => {
  try {
    const site = await Site.findById(req.params.id)
      .populate('assignedSupervisorId', 'name email')
      .populate('assignedAdminId', 'name email');

    if (!site) {
      return res.status(404).json({ message: 'Site not found' });
    }

    const paymentPhases = await PaymentPhase.find({ siteId: site._id }).sort({ phaseNumber: 1 });

    return res.json({ site, paymentPhases });
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching site details', error: error.message });
  }
});

// @route PUT /sites/:id (Master Admin only)
router.put('/:id', requireRole(['master_admin']), async (req, res) => {
  try {
    const { name, location, assignedSupervisorId, assignedAdminId, currentPaymentPhase } = req.body;
    const site = await runTransaction(async session => {
      const current = await Site.findById(req.params.id).session(session);
      if (!current) return null;

      if (name) current.name = name;
      if (location) current.location = location;
      if (currentPaymentPhase) current.currentPaymentPhase = currentPaymentPhase;
      await setSiteAssignee(current, 'assignedSupervisorId', 'supervisor', assignedSupervisorId, session);
      await setSiteAssignee(current, 'assignedAdminId', 'admin', assignedAdminId, session);
      await current.save({ session });

      await logAudit({
        user: req.user, action: 'UPDATE', targetType: 'Site', targetId: current._id, siteId: current._id,
        details: 'Updated site ' + current.name,
        session,
      });
      return current;
    });

    if (!site) return res.status(404).json({ message: 'Site not found' });
    return res.json(site);
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    return res.status(500).json({ message: 'Error updating site', error: error.message });
  }
});

// @route POST /sites/:id/payment-phase (Master Admin only)
router.post('/:id/payment-phase', requireRole(['master_admin']), async (req, res) => {
  try {
    const { phaseNumber, phaseTitle, amount, status } = req.body;
    const site = await Site.findById(req.params.id);
    if (!site) {
      return res.status(404).json({ message: 'Site not found' });
    }

    const newPhase = await PaymentPhase.create({
      siteId: site._id,
      phaseNumber: Number(phaseNumber) || 1,
      phaseTitle: phaseTitle || `Phase ${phaseNumber}`,
      amount: Number(amount) || 0,
      status: status || 'in_progress',
      setBy: req.user._id,
    });

    site.currentPaymentPhase = phaseTitle || `Phase ${phaseNumber}`;
    await site.save();

    await logAudit({
      user: req.user,
      action: 'CREATE',
      targetType: 'PaymentPhase',
      targetId: newPhase._id,
      siteId: site._id,
      details: `Created Payment Phase '${phaseTitle}' (₹${amount}) for site ${site.name}`,
    });

    return res.status(201).json(newPhase);
  } catch (error) {
    return res.status(500).json({ message: 'Error setting payment phase', error: error.message });
  }
});

// @route PUT /sites/:id/payment-phase/:phaseId (Master Admin / Admin)
router.put('/:id/payment-phase/:phaseId', requireRole(['master_admin', 'admin']), requireSiteAccess(), async (req, res) => {
  try {
    const { phaseTitle, phaseNumber, amount, status } = req.body;
    const phase = await PaymentPhase.findOne({ _id: req.params.phaseId, siteId: req.params.id });

    if (!phase) {
      return res.status(404).json({ message: 'Payment phase not found' });
    }

    if (phaseTitle !== undefined) phase.phaseTitle = phaseTitle;
    if (phaseNumber !== undefined) phase.phaseNumber = Number(phaseNumber);
    if (amount !== undefined) phase.amount = Number(amount);
    if (status !== undefined) phase.status = status;

    await phase.save();

    // If status is in_progress or updated, update current site payment phase text
    if (status === 'in_progress' || phaseTitle) {
      await Site.findByIdAndUpdate(req.params.id, { currentPaymentPhase: phase.phaseTitle });
    }

    await logAudit({
      user: req.user,
      action: 'UPDATE',
      targetType: 'PaymentPhase',
      targetId: phase._id,
      siteId: req.params.id,
      details: `Updated Payment Phase '${phase.phaseTitle}' to ₹${phase.amount} (${phase.status})`,
    });

    return res.json(phase);
  } catch (error) {
    return res.status(500).json({ message: 'Error updating payment phase', error: error.message });
  }
});

// @route DELETE /sites/:id/payment-phase/:phaseId (Master Admin only)
router.delete('/:id/payment-phase/:phaseId', requireRole(['master_admin']), async (req, res) => {
  try {
    const phase = await PaymentPhase.findOneAndDelete({ _id: req.params.phaseId, siteId: req.params.id });
    if (!phase) {
      return res.status(404).json({ message: 'Payment phase not found' });
    }

    return res.json({ message: 'Payment phase deleted successfully' });
  } catch (error) {
    return res.status(500).json({ message: 'Error deleting payment phase', error: error.message });
  }
});

export default router;

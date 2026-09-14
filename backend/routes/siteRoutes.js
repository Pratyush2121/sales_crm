import express from 'express';
import Site from '../models/Site.js';
import PaymentPhase from '../models/PaymentPhase.js';
import User from '../models/User.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { requireSiteAccess } from '../middleware/siteScopeMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';

const router = express.Router();

router.use(protect);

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

    const newSite = await Site.create({
      name,
      location,
      currentPaymentPhase: initialPaymentPhase || 'Phase 1 - Initial Advance',
      createdBy: req.user._id,
      assignedSupervisorId: assignedSupervisorId || null,
      assignedAdminId: assignedAdminId || null,
    });

    // Create initial payment phase record
    await PaymentPhase.create({
      siteId: newSite._id,
      phaseNumber: 1,
      phaseTitle: initialPaymentPhase || 'Phase 1 - Initial Advance',
      amount: 0,
      status: 'in_progress',
      setBy: req.user._id,
    });

    // Update assigned user models
    if (assignedSupervisorId) {
      await User.findByIdAndUpdate(assignedSupervisorId, { $addToSet: { assignedSiteIds: newSite._id } });
    }
    if (assignedAdminId) {
      await User.findByIdAndUpdate(assignedAdminId, { $addToSet: { assignedSiteIds: newSite._id } });
    }

    await logAudit({
      user: req.user,
      action: 'CREATE',
      targetType: 'Site',
      targetId: newSite._id,
      siteId: newSite._id,
      details: `Created new site: ${name} (${location})`,
    });

    return res.status(201).json(newSite);
  } catch (error) {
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
    const site = await Site.findById(req.params.id);
    if (!site) {
      return res.status(404).json({ message: 'Site not found' });
    }

    if (name) site.name = name;
    if (location) site.location = location;
    if (currentPaymentPhase) site.currentPaymentPhase = currentPaymentPhase;

    if (assignedSupervisorId !== undefined && assignedSupervisorId !== site.assignedSupervisorId?.toString()) {
      site.assignedSupervisorId = assignedSupervisorId || null;
      if (assignedSupervisorId) {
        await User.findByIdAndUpdate(assignedSupervisorId, { $addToSet: { assignedSiteIds: site._id } });
      }
    }

    if (assignedAdminId !== undefined && assignedAdminId !== site.assignedAdminId?.toString()) {
      site.assignedAdminId = assignedAdminId || null;
      if (assignedAdminId) {
        await User.findByIdAndUpdate(assignedAdminId, { $addToSet: { assignedSiteIds: site._id } });
      }
    }

    await site.save();

    await logAudit({
      user: req.user,
      action: 'UPDATE',
      targetType: 'Site',
      targetId: site._id,
      siteId: site._id,
      details: `Updated site info: ${site.name}`,
    });

    return res.json(site);
  } catch (error) {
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
router.put('/:id/payment-phase/:phaseId', requireRole(['master_admin', 'admin']), async (req, res) => {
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

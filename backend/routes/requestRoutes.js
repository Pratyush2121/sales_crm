import express from 'express';
import Request from '../models/Request.js';
import Site from '../models/Site.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { requireSiteAccess } from '../middleware/siteScopeMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';

import { upload, handleImageUpload } from '../middleware/uploadMiddleware.js';

const router = express.Router();

router.use(protect);

// @route POST /requests (Supervisor raises request for site)
router.post(
  '/',
  requireRole(['supervisor', 'master_admin']),
  requireSiteAccess(),
  upload.single('photo'),
  handleImageUpload,
  async (req, res) => {
    try {
      const { siteId, type, title, description, amount } = req.body;
      if (!siteId || !type || !title || !description) {
        return res.status(400).json({ message: 'siteId, type, title, and description are required' });
      }

      const imageUrl = req.uploadedImageUrl || req.body.imageUrl || '';

      const newRequest = await Request.create({
        siteId,
        raisedBy: req.user._id,
        type,
        title,
        description,
        amount: Number(amount) || 0,
        imageUrl,
        status: 'pending',
      });

      const site = await Site.findById(siteId);

      await logAudit({
        user: req.user,
        action: 'CREATE',
        targetType: 'Request',
        targetId: newRequest._id,
        siteId,
        details: `Raised ${type} request '${title}' (₹${amount || 0}) for site ${site ? site.name : siteId}`,
      });

      return res.status(201).json(newRequest);
    } catch (error) {
      return res.status(500).json({ message: 'Error raising request', error: error.message });
    }
  }
);

// @route GET /requests (Admin & Master Admin view request queue, scoped by assigned sites)
router.get('/', async (req, res) => {
  try {
    const { siteId, status } = req.query;
    let filter = {};

    if (req.user.role !== 'master_admin') {
      const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
      filter.siteId = { $in: assignedIds };
    }

    if (siteId) {
      // Validate site access for non-master admins
      if (req.user.role !== 'master_admin') {
        const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
        if (!assignedIds.includes(siteId.toString())) {
          return res.status(403).json({ message: 'Access denied to requests of unassigned site' });
        }
      }
      filter.siteId = siteId;
    }

    if (status) {
      filter.status = status;
    }

    const requests = await Request.find(filter)
      .populate('siteId', 'name location')
      .populate('raisedBy', 'name email role')
      .populate('reviewedBy', 'name email role')
      .sort({ createdAt: -1 });

    return res.json(requests);
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching requests', error: error.message });
  }
});

// @route PATCH /requests/:id (Admin / Master Admin Approve or Reject with comment)
// Golden rule: NO EDIT or DELETE by Supervisor or Admin. Only status update by Admin/Master Admin.
router.patch('/:id', requireRole(['admin', 'master_admin']), async (req, res) => {
  try {
    const { status, comment } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: "Status must be 'approved' or 'rejected'" });
    }

    const requestItem = await Request.findById(req.params.id).populate('siteId', 'name');
    if (!requestItem) {
      return res.status(404).json({ message: 'Request not found' });
    }

    if (!requestItem.siteId) return res.status(409).json({ message: 'Request has no valid site' });

    // Verify Admin site scope
    if (req.user.role === 'admin') {
      const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
      if (!assignedIds.includes(requestItem.siteId._id.toString())) {
        return res.status(403).json({ message: 'Security Violation: Cannot review request for unassigned site' });
      }
    }

    const updated = await Request.findOneAndUpdate(
      { _id: requestItem._id, status: 'pending' },
      { $set: { status, comment: comment || '', reviewedBy: req.user._id } },
      { new: true, runValidators: true }
    ).populate('siteId', 'name');
    if (!updated) return res.status(409).json({ message: 'Request has already been reviewed' });

    await logAudit({
      user: req.user,
      action: status === 'approved' ? 'APPROVE' : 'REJECT',
      targetType: 'Request',
      targetId: requestItem._id,
      siteId: requestItem.siteId._id,
      details: `${status.toUpperCase()} request '${requestItem.title}' with comment: '${comment || 'No comment'}'`,
    });

    return res.json(updated);
  } catch (error) {
    return res.status(500).json({ message: 'Error updating request status', error: error.message });
  }
});

export default router;

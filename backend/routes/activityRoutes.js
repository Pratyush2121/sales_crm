import express from 'express';
import Activity from '../models/Activity.js';
import Site from '../models/Site.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { requireSiteAccess } from '../middleware/siteScopeMiddleware.js';
import { upload, handleImageUpload } from '../middleware/uploadMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';

const router = express.Router();

router.use(protect);

// @route POST /activity (Supervisor logs daily activity with photo & auto GPS)
router.post(
  '/',
  requireRole(['supervisor', 'master_admin']),
  upload.single('photo'),
  handleImageUpload,
  async (req, res) => {
    try {
      const { siteId, description, latitude, longitude, address } = req.body;
      if (!siteId || !description) {
        return res.status(400).json({ message: 'siteId and description are required' });
      }

      // Check site scope for supervisor
      if (req.user.role === 'supervisor') {
        const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
        if (!assignedIds.includes(siteId.toString())) {
          return res.status(403).json({ message: 'Security Violation: Cannot log activity for unassigned site' });
        }
      }

      const imageUrl = req.uploadedImageUrl || req.body.imageUrl || '';

      const gpsLocation = {
        latitude: latitude ? parseFloat(latitude) : null,
        longitude: longitude ? parseFloat(longitude) : null,
        address: address || '',
      };

      const newActivity = await Activity.create({
        siteId,
        loggedBy: req.user._id,
        description,
        imageUrl,
        gpsLocation,
        timestamp: new Date(),
      });

      const site = await Site.findById(siteId);

      await logAudit({
        user: req.user,
        action: 'CREATE',
        targetType: 'Activity',
        targetId: newActivity._id,
        siteId,
        details: `Logged site activity: '${description.slice(0, 40)}...' for site ${site ? site.name : siteId}`,
      });

      return res.status(201).json(newActivity);
    } catch (error) {
      return res.status(500).json({ message: 'Error logging activity', error: error.message });
    }
  }
);

// @route GET /activity/:siteId (Scoped, chronological feed, newest first)
router.get('/:siteId', requireSiteAccess(), async (req, res) => {
  try {
    const { date } = req.query;
    let query = { siteId: req.params.siteId };

    if (date) {
      const startDate = new Date(date);
      startDate.setHours(0, 0, 0, 0);
      const endDate = new Date(date);
      endDate.setHours(23, 59, 59, 999);
      query.timestamp = { $gte: startDate, $lte: endDate };
    }

    const activities = await Activity.find(query)
      .populate('loggedBy', 'name email role')
      .sort({ timestamp: -1 });

    return res.json(activities);
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching activities', error: error.message });
  }
});

export default router;

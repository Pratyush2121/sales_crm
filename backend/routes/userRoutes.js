import express from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Site from '../models/Site.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';

const router = express.Router();

// Master Admin only routes
router.use(protect, requireRole(['master_admin']));

// @route GET /users
router.get('/', async (req, res) => {
  try {
    const users = await User.find()
      .select('-passwordHash -refreshToken')
      .populate('assignedSiteIds', 'name location');
    return res.json(users);
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching users', error: error.message });
  }
});

// @route POST /users (Create Supervisor or Admin)
router.post('/', async (req, res) => {
  try {
    const { name, email, password, role, assignedSiteIds } = req.body;
    if (!name || !email || !password || !role) {
      return res.status(400).json({ message: 'Name, email, password and role are required' });
    }

    if (!['supervisor', 'admin', 'master_admin'].includes(role)) {
      return res.status(400).json({ message: 'Invalid role specified' });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({ message: 'User with this email already exists' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const newUser = await User.create({
      name,
      email: email.toLowerCase(),
      passwordHash,
      role,
      assignedSiteIds: assignedSiteIds || [],
    });

    // Update sites if assigned
    if (assignedSiteIds && assignedSiteIds.length > 0) {
      if (role === 'supervisor') {
        await Site.updateMany(
          { _id: { $in: assignedSiteIds } },
          { assignedSupervisorId: newUser._id }
        );
      } else if (role === 'admin') {
        await Site.updateMany(
          { _id: { $in: assignedSiteIds } },
          { assignedAdminId: newUser._id }
        );
      }
    }

    await logAudit({
      user: req.user,
      action: 'CREATE',
      targetType: 'User',
      targetId: newUser._id,
      details: `Created ${role} user: ${name} (${email})`,
    });

    return res.status(201).json(newUser.toSafeObject());
  } catch (error) {
    return res.status(500).json({ message: 'Error creating user', error: error.message });
  }
});

// @route PATCH /users/:id/assignments (Assign / Update sites)
router.patch('/:id/assignments', async (req, res) => {
  try {
    const { assignedSiteIds } = req.body;
    const userToUpdate = await User.findById(req.params.id);
    if (!userToUpdate) {
      return res.status(404).json({ message: 'User not found' });
    }

    userToUpdate.assignedSiteIds = assignedSiteIds || [];
    await userToUpdate.save();

    // Also update site documents
    if (userToUpdate.role === 'supervisor') {
      await Site.updateMany({ assignedSupervisorId: userToUpdate._id }, { $unset: { assignedSupervisorId: 1 } });
      await Site.updateMany({ _id: { $in: assignedSiteIds } }, { assignedSupervisorId: userToUpdate._id });
    } else if (userToUpdate.role === 'admin') {
      await Site.updateMany({ assignedAdminId: userToUpdate._id }, { $unset: { assignedAdminId: 1 } });
      await Site.updateMany({ _id: { $in: assignedSiteIds } }, { assignedAdminId: userToUpdate._id });
    }

    await logAudit({
      user: req.user,
      action: 'UPDATE',
      targetType: 'User',
      targetId: userToUpdate._id,
      details: `Updated site assignments for ${userToUpdate.name} (${userToUpdate.role})`,
    });

    return res.json(userToUpdate.toSafeObject());
  } catch (error) {
    return res.status(500).json({ message: 'Error updating assignments', error: error.message });
  }
});

export default router;

import mongoose from 'mongoose';
import express from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Site from '../models/Site.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';
import { runTransaction } from '../utils/db.js';

const router = express.Router();

// Master Admin only routes
router.use(protect, requireRole(['master_admin']));

async function syncSiteAssignments(user, siteIds, session) {
  if (!Array.isArray(siteIds) || siteIds.some(id => !mongoose.isObjectIdOrHexString(id))) {
    const error = new Error('Select valid site IDs');
    error.status = 400;
    throw error;
  }

  const uniqueIds = [...new Set(siteIds.map(String))];
  const sites = await Site.countDocuments({ _id: { $in: uniqueIds } }).session(session);
  if (sites !== uniqueIds.length) {
    const error = new Error('One or more assigned sites do not exist');
    error.status = 400;
    throw error;
  }

  user.assignedSiteIds = uniqueIds;
  await user.save({ session });
  const field = { supervisor: 'assignedSupervisorId', admin: 'assignedAdminId' }[user.role];
  if (!field) return;

  await Site.updateMany(
    { [field]: user._id, _id: { $nin: uniqueIds } }, { $unset: { [field]: 1 } }, { session }
  );
  await Site.updateMany(
    { _id: { $in: uniqueIds } }, { $set: { [field]: user._id } }, { session }
  );
  await User.updateMany(
    { _id: { $ne: user._id }, role: user.role, assignedSiteIds: { $in: uniqueIds } },
    { $pull: { assignedSiteIds: { $in: uniqueIds } } },
    { session }
  );
}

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

    const newUser = await runTransaction(async session => {
      const user = new User({ name, email: email.toLowerCase(), passwordHash, role });
      await syncSiteAssignments(user, assignedSiteIds ?? [], session);
      await logAudit({
        user: req.user, action: 'CREATE', targetType: 'User', targetId: user._id,
        details: 'Created ' + user.role + ' user ' + user.name,
        session,
      });
      return user;
    });

    return res.status(201).json(newUser.toSafeObject());
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    return res.status(500).json({ message: 'Error creating user', error: error.message });
  }
});

// @route PATCH /users/:id/assignments (Assign / Update sites)
router.patch('/:id/assignments', async (req, res) => {
  try {
    const { assignedSiteIds } = req.body;
    const userToUpdate = await runTransaction(async session => {
      const user = await User.findById(req.params.id).session(session);
      if (!user) return null;
      await syncSiteAssignments(user, assignedSiteIds ?? [], session);
      await logAudit({
        user: req.user, action: 'UPDATE', targetType: 'User', targetId: user._id,
        details: 'Updated site assignments for ' + user.name,
        session,
      });
      return user;
    });

    if (!userToUpdate) return res.status(404).json({ message: 'User not found' });
    return res.json(userToUpdate.toSafeObject());
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    return res.status(500).json({ message: 'Error updating assignments', error: error.message });
  }
});

export default router;

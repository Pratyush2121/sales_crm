import mongoose from 'mongoose';
import express from 'express';
import InventoryItem from '../models/InventoryItem.js';
import InventoryTransfer from '../models/InventoryTransfer.js';
import Site from '../models/Site.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { requireSiteAccess } from '../middleware/siteScopeMiddleware.js';
import { upload, handleImageUpload } from '../middleware/uploadMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';
import { runTransaction } from '../utils/db.js';

const router = express.Router();

router.use(protect);

// @route GET /inventory/master (Master Admin only)
router.get('/master', requireRole(['master_admin']), async (req, res) => {
  try {
    const masterItems = await InventoryItem.find({ ownerScope: 'MASTER' }).sort({ name: 1 });
    return res.json(masterItems);
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching master inventory', error: error.message });
  }
});

// @route POST /inventory/master (Master Admin only - add stock to central pool)
router.post(
  '/master',
  requireRole(['master_admin']),
  upload.single('image'),
  handleImageUpload,
  async (req, res) => {
    try {
      const { name, quantity, unit, unitCost, paidToName, debitBy, managedBy, paidAmount } = req.body;
      const itemName = typeof name === 'string' ? name.trim() : '';
      const itemUnit = typeof unit === 'string' && unit.trim() ? unit.trim() : 'units';
      const qty = Number(quantity);
      const cost = unitCost === undefined ? undefined : Number(unitCost);
      const paid = paidAmount === undefined ? 0 : Number(paidAmount);
      if (!itemName || !Number.isFinite(qty) || qty <= 0 ||
          (cost !== undefined && (!Number.isFinite(cost) || cost < 0)) ||
          !Number.isFinite(paid) || paid < 0) {
        return res.status(400).json({ message: 'Enter a material name, positive quantity, and valid costs' });
      }

      const fields = {};
      const imageUrl = req.uploadedImageUrl || req.body.imageUrl;
      if (imageUrl) fields.imageUrl = imageUrl;
      if (cost !== undefined) fields.unitCost = cost;
      if (paidToName) fields.paidToName = paidToName;
      if (debitBy) fields.debitBy = debitBy;
      if (managedBy) fields.managedBy = managedBy;

      const masterItem = await InventoryItem.findOneAndUpdate(
        { name: itemName, unit: itemUnit, ownerScope: 'MASTER' },
        { $inc: { quantity: qty, paidAmount: paid }, $set: fields },
        { upsert: true, new: true, runValidators: true, collation: { locale: 'en', strength: 2 } }
      );

      await logAudit({
        user: req.user,
        action: 'CREATE',
        targetType: 'InventoryItem',
        targetId: masterItem._id,
        details: `Added ${quantity} ${masterItem.unit} of '${name}' to Master Pool (Unit Cost: ₹${masterItem.unitCost})`,
      });

      return res.status(201).json(masterItem);
    } catch (error) {
      return res.status(500).json({ message: 'Error adding master inventory stock', error: error.message });
    }
  }
);

// @route PUT /inventory/:id (Master Admin / Admin edit inventory item)
router.put('/:id', requireRole(['master_admin', 'admin']), upload.single('image'), handleImageUpload, async (req, res) => {
  try {
    const { name, quantity, unit, unitCost, paidToName, debitBy, managedBy, paidAmount } = req.body;
    const item = await InventoryItem.findById(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Inventory item not found' });
    }

    if (req.user.role === 'admin' && (item.ownerScope !== 'site' || !req.user.assignedSiteIds.some(id => id.equals(item.siteId)))) {
      return res.status(403).json({ message: 'Cannot edit inventory outside assigned sites' });
    }

    const amounts = [quantity, unitCost, paidAmount].filter(value => value !== undefined);
    if (amounts.some(value => !Number.isFinite(Number(value)) || Number(value) < 0)) {
      return res.status(400).json({ message: 'Quantity, unit cost and paid amount must be non-negative numbers' });
    }

    if (name) item.name = name;
    if (quantity !== undefined) item.quantity = Number(quantity);
    if (unit) item.unit = unit;
    if (unitCost !== undefined) item.unitCost = Number(unitCost);
    if (paidToName !== undefined) item.paidToName = paidToName;
    if (debitBy !== undefined) item.debitBy = debitBy;
    if (managedBy !== undefined) item.managedBy = managedBy;
    if (paidAmount !== undefined) item.paidAmount = Number(paidAmount);
    if (req.uploadedImageUrl) item.imageUrl = req.uploadedImageUrl;
    else if (req.body.imageUrl) item.imageUrl = req.body.imageUrl;

    await item.save();

    await logAudit({
      user: req.user,
      action: 'UPDATE',
      targetType: 'InventoryItem',
      targetId: item._id,
      siteId: item.siteId || null,
      details: `Updated inventory item: '${item.name}' (Stock: ${item.quantity} ${item.unit}, Unit Cost: ₹${item.unitCost}, Paid: ₹${item.paidAmount})`,
    });

    return res.json(item);
  } catch (error) {
    return res.status(500).json({ message: 'Error updating inventory item', error: error.message });
  }
});

// @route DELETE /inventory/:id (Master Admin only)
router.delete('/:id', requireRole(['master_admin']), async (req, res) => {
  try {
    const item = await InventoryItem.findByIdAndDelete(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Inventory item not found' });
    }

    await logAudit({
      user: req.user,
      action: 'DELETE',
      targetType: 'InventoryItem',
      targetId: req.params.id,
      details: `Deleted inventory item '${item.name}'`,
    });

    return res.json({ message: 'Inventory item deleted successfully' });
  } catch (error) {
    return res.status(500).json({ message: 'Error deleting inventory item', error: error.message });
  }
});

// @route POST /inventory/transfer (Master Admin only: Transfer from Master -> Site)
router.post('/transfer', requireRole(['master_admin']), async (req, res) => {
  const { masterItemId, siteId, quantity } = req.body;
  const qtyToTransfer = Number(quantity);
  if (!mongoose.isValidObjectId(masterItemId) || !mongoose.isValidObjectId(siteId) ||
      !Number.isFinite(qtyToTransfer) || qtyToTransfer <= 0) {
    return res.status(400).json({ message: 'Valid item, site, and positive quantity are required' });
  }

  try {
    const result = await runTransaction(async session => {
      const targetSite = await Site.findById(siteId).session(session);
      if (!targetSite) return { status: 404, body: { message: 'Target site not found' } };

      const scope = { _id: masterItemId, ownerScope: 'MASTER' };
      const masterItem = await InventoryItem.findOneAndUpdate(
        { ...scope, quantity: { $gte: qtyToTransfer } },
        { $inc: { quantity: -qtyToTransfer } },
        { new: true, session }
      );
      if (!masterItem) {
        const current = await InventoryItem.findOne(scope).session(session);
        return current
          ? { status: 400, body: { message: 'Insufficient master stock. Available: ' + current.quantity } }
          : { status: 404, body: { message: 'Master inventory item not found' } };
      }

      const siteItem = await InventoryItem.findOneAndUpdate(
        { name: masterItem.name, unit: masterItem.unit, ownerScope: 'site', siteId },
        {
          $inc: { quantity: qtyToTransfer },
          $set: { unitCost: masterItem.unitCost },
          $setOnInsert: { imageUrl: masterItem.imageUrl },
        },
        { new: true, upsert: true, session, collation: { locale: 'en', strength: 2 } }
      );

      const transfer = await new InventoryTransfer({
        itemId: masterItem._id,
        itemName: masterItem.name,
        fromScope: 'MASTER',
        toScope: siteId,
        quantity: qtyToTransfer,
        unitCostAtTransfer: masterItem.unitCost,
        transferredBy: req.user._id,
      }).save({ session });

      await logAudit({
        user: req.user,
        action: 'TRANSFER',
        targetType: 'InventoryItem',
        targetId: siteItem._id,
        siteId,
        details: 'Transferred ' + qtyToTransfer + ' ' + masterItem.unit + ' of ' + masterItem.name + ' to ' + targetSite.name,
        session,
      });

      return {
        status: 200,
        body: { message: 'Transfer successful', transfer, updatedMasterQuantity: masterItem.quantity, siteItem },
      };
    });

    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Stock transfer failed:', error.name);
    return res.status(500).json({ message: 'Stock transfer could not be completed' });
  }
});

// @route GET /inventory/:siteId (Scoped snapshot of site inventory)
router.get('/:siteId', requireSiteAccess(), async (req, res) => {
  try {
    const siteInventory = await InventoryItem.find({
      ownerScope: 'site',
      siteId: req.params.siteId,
    }).sort({ name: 1 });

    return res.json(siteInventory);
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching site inventory', error: error.message });
  }
});

// @route PATCH /inventory/:id/usage (Supervisor logs usage - DECREASE ONLY)
router.patch('/:id/usage', requireRole(['supervisor', 'master_admin']), async (req, res) => {
  try {
    const { quantityUsed, notes } = req.body;
    const usedQty = Number(quantityUsed);

    if (!Number.isFinite(usedQty) || usedQty <= 0) {
      return res.status(400).json({ message: 'A positive quantityUsed value is required' });
    }

    const item = await InventoryItem.findById(req.params.id);
    if (!item || item.ownerScope !== 'site') {
      return res.status(404).json({ message: 'Site inventory item not found' });
    }

    // Verify supervisor site access
    if (req.user.role === 'supervisor') {
      const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
      if (!assignedIds.includes(item.siteId.toString())) {
        return res.status(403).json({ message: 'Security Violation: Cannot update inventory of unassigned site' });
      }
    }

    if (item.quantity < usedQty) {
      return res.status(400).json({
        message: `Usage exceeds current stock! Available: ${item.quantity} ${item.unit}, Tried to use: ${usedQty}`,
      });
    }

    const updatedItem = await InventoryItem.findOneAndUpdate(
      { _id: item._id, quantity: { $gte: usedQty } },
      { $inc: { quantity: -usedQty } },
      { new: true }
    );
    if (!updatedItem) return res.status(409).json({ message: 'Stock changed. Reload and try again.' });

    const site = await Site.findById(item.siteId);

    await logAudit({
      user: req.user,
      action: 'UPDATE',
      targetType: 'InventoryItem',
      targetId: item._id,
      siteId: item.siteId,
      details: `Used ${usedQty} ${item.unit} of '${item.name}' at site ${site ? site.name : item.siteId}. ${notes ? `Note: ${notes}` : ''}`,
    });

    return res.json({
      message: 'Inventory usage updated successfully',
      item: updatedItem,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error logging inventory usage', error: error.message });
  }
});

// @route PUT /inventory/:id (Master Admin / Admin edit inventory item)
export default router;

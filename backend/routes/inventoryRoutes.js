import express from 'express';
import InventoryItem from '../models/InventoryItem.js';
import InventoryTransfer from '../models/InventoryTransfer.js';
import Site from '../models/Site.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { requireSiteAccess } from '../middleware/siteScopeMiddleware.js';
import { upload, handleImageUpload } from '../middleware/uploadMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';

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
      if (!name || quantity === undefined) {
        return res.status(400).json({ message: 'Name and quantity are required' });
      }

      const imageUrl = req.uploadedImageUrl || req.body.imageUrl || '';

      // Check if item already exists in Master pool
      let masterItem = await InventoryItem.findOne({ name: new RegExp(`^${name}$`, 'i'), ownerScope: 'MASTER' });
      if (masterItem) {
        masterItem.quantity += parseFloat(quantity);
        if (unitCost !== undefined) masterItem.unitCost = parseFloat(unitCost);
        if (unit) masterItem.unit = unit;
        if (imageUrl) masterItem.imageUrl = imageUrl;
        if (paidToName) masterItem.paidToName = paidToName;
        if (debitBy) masterItem.debitBy = debitBy;
        if (managedBy) masterItem.managedBy = managedBy;
        if (paidAmount !== undefined) masterItem.paidAmount = (masterItem.paidAmount || 0) + parseFloat(paidAmount);
        await masterItem.save();
      } else {
        masterItem = await InventoryItem.create({
          name,
          quantity: parseFloat(quantity),
          unit: unit || 'units',
          unitCost: parseFloat(unitCost) || 0,
          ownerScope: 'MASTER',
          siteId: null,
          imageUrl,
          paidToName: paidToName || '',
          debitBy: debitBy || '',
          managedBy: managedBy || '',
          paidAmount: parseFloat(paidAmount) || 0,
        });
      }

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

    if (name) item.name = name;
    if (quantity !== undefined) item.quantity = parseFloat(quantity);
    if (unit) item.unit = unit;
    if (unitCost !== undefined) item.unitCost = parseFloat(unitCost);
    if (paidToName !== undefined) item.paidToName = paidToName;
    if (debitBy !== undefined) item.debitBy = debitBy;
    if (managedBy !== undefined) item.managedBy = managedBy;
    if (paidAmount !== undefined) item.paidAmount = parseFloat(paidAmount) || 0;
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
  try {
    const { masterItemId, siteId, quantity } = req.body;
    const qtyToTransfer = parseFloat(quantity);

    if (!masterItemId || !siteId || !qtyToTransfer || qtyToTransfer <= 0) {
      return res.status(400).json({ message: 'masterItemId, siteId, and a positive quantity are required' });
    }

    const masterItem = await InventoryItem.findById(masterItemId);
    if (!masterItem || masterItem.ownerScope !== 'MASTER') {
      return res.status(404).json({ message: 'Master inventory item not found' });
    }

    if (masterItem.quantity < qtyToTransfer) {
      return res.status(400).json({
        message: `Insufficient Master stock! Available: ${masterItem.quantity} ${masterItem.unit}, Requested: ${qtyToTransfer}`,
      });
    }

    const targetSite = await Site.findById(siteId);
    if (!targetSite) {
      return res.status(404).json({ message: 'Target site not found' });
    }

    // Deduct quantity from Master Pool
    masterItem.quantity -= qtyToTransfer;
    await masterItem.save();

    // Check if item already exists at target site
    let siteItem = await InventoryItem.findOne({
      name: new RegExp(`^${masterItem.name}$`, 'i'),
      ownerScope: 'site',
      siteId,
    });

    if (siteItem) {
      siteItem.quantity += qtyToTransfer;
      siteItem.unitCost = masterItem.unitCost; // carry forward unit cost
      await siteItem.save();
    } else {
      siteItem = await InventoryItem.create({
        name: masterItem.name,
        quantity: qtyToTransfer,
        unit: masterItem.unit,
        unitCost: masterItem.unitCost,
        ownerScope: 'site',
        siteId,
        imageUrl: masterItem.imageUrl,
      });
    }

    // Create transfer audit record
    const transferRecord = await InventoryTransfer.create({
      itemId: masterItem._id,
      itemName: masterItem.name,
      fromScope: 'MASTER',
      toScope: siteId,
      quantity: qtyToTransfer,
      unitCostAtTransfer: masterItem.unitCost,
      transferredBy: req.user._id,
      timestamp: new Date(),
    });

    await logAudit({
      user: req.user,
      action: 'TRANSFER',
      targetType: 'InventoryItem',
      targetId: siteItem._id,
      siteId,
      details: `Transferred ${qtyToTransfer} ${masterItem.unit} of '${masterItem.name}' (Unit Cost: $${masterItem.unitCost}) to site '${targetSite.name}'`,
    });

    return res.status(200).json({
      message: 'Transfer successful',
      transfer: transferRecord,
      updatedMasterQuantity: masterItem.quantity,
      siteItem,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error performing stock transfer', error: error.message });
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
    const usedQty = parseFloat(quantityUsed);

    if (!usedQty || usedQty <= 0) {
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

    item.quantity -= usedQty;
    await item.save();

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
      item,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error logging inventory usage', error: error.message });
  }
});

// @route PUT /inventory/:id (Master Admin / Admin edit inventory item)
router.put('/:id', requireRole(['master_admin', 'admin']), upload.single('image'), handleImageUpload, async (req, res) => {
  try {
    const { name, quantity, unit, unitCost } = req.body;
    const item = await InventoryItem.findById(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Inventory item not found' });
    }

    if (name) item.name = name;
    if (quantity !== undefined) item.quantity = parseFloat(quantity);
    if (unit) item.unit = unit;
    if (unitCost !== undefined) item.unitCost = parseFloat(unitCost);
    if (req.uploadedImageUrl) item.imageUrl = req.uploadedImageUrl;
    else if (req.body.imageUrl) item.imageUrl = req.body.imageUrl;

    await item.save();

    await logAudit({
      user: req.user,
      action: 'UPDATE',
      targetType: 'InventoryItem',
      targetId: item._id,
      siteId: item.siteId || null,
      details: `Updated inventory item: '${item.name}' (Stock: ${item.quantity} ${item.unit}, Unit Cost: ₹${item.unitCost})`,
    });

    return res.json(item);
  } catch (error) {
    return res.status(500).json({ message: 'Error updating inventory item', error: error.message });
  }
});

export default router;

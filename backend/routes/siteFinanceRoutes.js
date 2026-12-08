import express from 'express';
import SiteFinance from '../models/SiteFinance.js';
import Site from '../models/Site.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';

const router = express.Router();

router.use(protect);

// @route GET /site-finance (Admin & Master Admin get finance transactions, filterable by siteId)
router.get('/', requireRole(['admin', 'master_admin']), async (req, res) => {
  try {
    const { siteId } = req.query;
    let filter = {};

    if (req.user.role === 'admin') {
      const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
      filter.siteId = { $in: assignedIds };
    }

    if (siteId && siteId !== 'ALL') {
      if (req.user.role === 'admin') {
        const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
        if (!assignedIds.includes(siteId.toString())) {
          return res.status(403).json({ message: 'Access denied to finance data for unassigned site' });
        }
      }
      filter.siteId = siteId;
    }

    const transactions = await SiteFinance.find(filter)
      .populate('siteId', 'name location')
      .populate('createdBy', 'name email role')
      .sort({ date: -1, createdAt: -1 });

    // Calculate Summary Totals
    let totalMaterialAmount = 0;
    let totalDebitAmount = 0;
    let totalCreditAmount = 0;

    transactions.forEach((tx) => {
      totalMaterialAmount += tx.amount || 0;
      totalDebitAmount += tx.debitAmount || 0;
      totalCreditAmount += tx.creditAmount || 0;
    });

    const netBalance = totalDebitAmount - totalCreditAmount;

    return res.json({
      transactions,
      summary: {
        totalMaterialAmount,
        totalDebitAmount,
        totalCreditAmount,
        netBalance,
      },
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching site finance data', error: error.message });
  }
});

// @route POST /site-finance (Admin & Master Admin add transaction)
router.post('/', requireRole(['admin', 'master_admin']), async (req, res) => {
  try {
    const { siteId, date, material, amount, debitName, debitAmount, creditName, creditAmount, remark } = req.body;

    if (!siteId) {
      return res.status(400).json({ message: 'siteId is required' });
    }

    if (req.user.role === 'admin') {
      const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
      if (!assignedIds.includes(siteId.toString())) {
        return res.status(403).json({ message: 'Cannot add finance transaction for unassigned site' });
      }
    }

    const newTx = await SiteFinance.create({
      siteId,
      date: date ? new Date(date) : new Date(),
      material: material || '',
      amount: parseFloat(amount) || 0,
      debitName: debitName || '',
      debitAmount: parseFloat(debitAmount) || 0,
      creditName: creditName || '',
      creditAmount: parseFloat(creditAmount) || 0,
      remark: remark || '',
      createdBy: req.user._id,
    });

    const site = await Site.findById(siteId);

    await logAudit({
      user: req.user,
      action: 'CREATE',
      targetType: 'SiteFinance',
      targetId: newTx._id,
      siteId,
      details: `Logged finance transaction: Material '${material || 'N/A'}' (Debit: ₹${debitAmount || 0}, Credit: ₹${creditAmount || 0}) for site ${site ? site.name : siteId}`,
    });

    return res.status(201).json(newTx);
  } catch (error) {
    return res.status(500).json({ message: 'Error creating site finance record', error: error.message });
  }
});

// @route POST /site-finance/batch (Admin & Master Admin import batch transactions from Excel)
router.post('/batch', requireRole(['admin', 'master_admin']), async (req, res) => {
  try {
    const { siteId, transactions } = req.body;

    if (!siteId || !Array.isArray(transactions) || transactions.length === 0) {
      return res.status(400).json({ message: 'siteId and a non-empty transactions array are required' });
    }

    if (req.user.role === 'admin') {
      const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
      if (!assignedIds.includes(siteId.toString())) {
        return res.status(403).json({ message: 'Cannot import finance transactions for unassigned site' });
      }
    }

    const recordsToInsert = transactions.map((row) => ({
      siteId,
      date: row.date ? new Date(row.date) : new Date(),
      material: row.material || '',
      amount: parseFloat(row.amount) || 0,
      debitName: row.debitName || '',
      debitAmount: parseFloat(row.debitAmount) || 0,
      creditName: row.creditName || '',
      creditAmount: parseFloat(row.creditAmount) || 0,
      remark: row.remark || '',
      createdBy: req.user._id,
    }));

    const insertedDocs = await SiteFinance.insertMany(recordsToInsert);

    const site = await Site.findById(siteId);

    await logAudit({
      user: req.user,
      action: 'CREATE',
      targetType: 'SiteFinance',
      targetId: siteId,
      siteId,
      details: `Imported ${insertedDocs.length} finance transactions via Excel for site '${site ? site.name : siteId}'`,
    });

    return res.status(201).json({
      message: `Successfully imported ${insertedDocs.length} payment records`,
      count: insertedDocs.length,
      records: insertedDocs,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error performing batch Excel import', error: error.message });
  }
});

// @route PUT /site-finance/:id (Admin & Master Admin edit transaction)
router.put('/:id', requireRole(['admin', 'master_admin']), async (req, res) => {
  try {
    const { siteId, date, material, amount, debitName, debitAmount, creditName, creditAmount, remark } = req.body;

    const tx = await SiteFinance.findById(req.params.id);
    if (!tx) {
      return res.status(404).json({ message: 'Finance record not found' });
    }

    if (req.user.role === 'admin') {
      const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
      if (!assignedIds.includes(tx.siteId.toString()) || (siteId && !assignedIds.includes(String(siteId)))) {
        return res.status(403).json({ message: 'Cannot edit finance record for unassigned site' });
      }
    }

    if (siteId) tx.siteId = siteId;
    if (date) tx.date = new Date(date);
    if (material !== undefined) tx.material = material;
    if (amount !== undefined) tx.amount = parseFloat(amount) || 0;
    if (debitName !== undefined) tx.debitName = debitName;
    if (debitAmount !== undefined) tx.debitAmount = parseFloat(debitAmount) || 0;
    if (creditName !== undefined) tx.creditName = creditName;
    if (creditAmount !== undefined) tx.creditAmount = parseFloat(creditAmount) || 0;
    if (remark !== undefined) tx.remark = remark;

    await tx.save();

    await logAudit({
      user: req.user,
      action: 'UPDATE',
      targetType: 'SiteFinance',
      targetId: tx._id,
      siteId: tx.siteId,
      details: `Updated finance record: Material '${tx.material}' (Debit: ₹${tx.debitAmount}, Credit: ₹${tx.creditAmount})`,
    });

    return res.json(tx);
  } catch (error) {
    return res.status(500).json({ message: 'Error updating finance record', error: error.message });
  }
});

// @route DELETE /site-finance/:id (Admin & Master Admin delete transaction)
router.delete('/:id', requireRole(['admin', 'master_admin']), async (req, res) => {
  try {
    const tx = await SiteFinance.findById(req.params.id);
    if (!tx) {
      return res.status(404).json({ message: 'Finance record not found' });
    }

    if (req.user.role === 'admin') {
      const assignedIds = (req.user.assignedSiteIds || []).map((id) => id.toString());
      if (!assignedIds.includes(tx.siteId.toString())) {
        return res.status(403).json({ message: 'Cannot delete finance record for unassigned site' });
      }
    }

    await SiteFinance.findByIdAndDelete(req.params.id);

    await logAudit({
      user: req.user,
      action: 'DELETE',
      targetType: 'SiteFinance',
      targetId: req.params.id,
      siteId: tx.siteId,
      details: `Deleted finance record for material '${tx.material}'`,
    });

    return res.json({ message: 'Finance record deleted successfully' });
  } catch (error) {
    return res.status(500).json({ message: 'Error deleting finance record', error: error.message });
  }
});

export default router;

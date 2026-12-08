import express from 'express';
import Site from '../models/Site.js';
import Request from '../models/Request.js';
import Activity from '../models/Activity.js';
import InventoryItem from '../models/InventoryItem.js';
import PaymentPhase from '../models/PaymentPhase.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';

const router = express.Router();

// Master Admin only routes
router.use(protect, requireRole(['master_admin']));

// @route GET /dashboard/summary (Company-wide overview summary)
router.get('/summary', async (req, res) => {
  try {
    const [totalSites, pendingRequests, stockValues, requestSpend, phaseSpend] = await Promise.all([
      Site.countDocuments(),
      Request.countDocuments({ status: 'pending' }),
      InventoryItem.aggregate([
        { $match: { ownerScope: { $in: ['MASTER', 'site'] } } },
        { $group: { _id: '$ownerScope', value: { $sum: { $multiply: ['$quantity', '$unitCost'] } } } },
      ]),
      Request.aggregate([
        { $match: { status: 'approved' } },
        { $group: { _id: null, value: { $sum: '$amount' } } },
      ]),
      PaymentPhase.aggregate([
        { $match: { status: 'completed' } },
        { $group: { _id: null, value: { $sum: '$amount' } } },
      ]),
    ]);
    const masterStockValue = stockValues.find(value => value._id === 'MASTER')?.value ?? 0;
    const siteStockValue = stockValues.find(value => value._id === 'site')?.value ?? 0;
    const totalCompanySpend = (requestSpend[0]?.value ?? 0) + (phaseSpend[0]?.value ?? 0);

    return res.json({
      totalSites,
      pendingRequests,
      masterStockValue,
      siteStockValue,
      totalCompanyStockValue: masterStockValue + siteStockValue,
      totalCompanySpend,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching summary', error: error.message });
  }
});

// @route GET /dashboard/:siteId (Site-wise rollup view)
router.get('/:siteId', async (req, res) => {
  try {
    const { siteId } = req.params;

    const site = await Site.findById(siteId)
      .populate('assignedSupervisorId', 'name email')
      .populate('assignedAdminId', 'name email');

    if (!site) {
      return res.status(404).json({ message: 'Site not found' });
    }

    const paymentPhases = await PaymentPhase.find({ siteId }).sort({ phaseNumber: 1 });
    const requests = await Request.find({ siteId }).sort({ createdAt: -1 });
    const recentActivities = await Activity.find({ siteId }).sort({ timestamp: -1 }).limit(5);
    const siteInventory = await InventoryItem.find({ ownerScope: 'site', siteId });

    // Financial Rollup Calculations
    const pendingRequestsCount = requests.filter((r) => r.status === 'pending').length;
    const approvedRequestsCount = requests.filter((r) => r.status === 'approved').length;
    const rejectedRequestsCount = requests.filter((r) => r.status === 'rejected').length;

    const approvedExpensesTotal = requests
      .filter((r) => r.status === 'approved')
      .reduce((sum, r) => sum + (r.amount || 0), 0);

    const completedPhasesTotal = paymentPhases
      .filter((p) => p.status === 'completed')
      .reduce((sum, p) => sum + (p.amount || 0), 0);

    const siteInventoryValue = siteInventory.reduce(
      (sum, item) => sum + item.quantity * item.unitCost,
      0
    );

    // Total Site Cost calculation: Material inventory value consumed/at site + completed phase payouts + approved request expenses
    const totalSiteCost = siteInventoryValue + completedPhasesTotal + approvedExpensesTotal;

    return res.json({
      site,
      paymentPhases,
      requestSummary: {
        total: requests.length,
        pending: pendingRequestsCount,
        approved: approvedRequestsCount,
        rejected: rejectedRequestsCount,
        approvedExpensesTotal,
      },
      recentActivities,
      siteInventory,
      siteInventoryValue,
      completedPhasesTotal,
      totalSiteCost,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching site rollup dashboard', error: error.message });
  }
});

export default router;

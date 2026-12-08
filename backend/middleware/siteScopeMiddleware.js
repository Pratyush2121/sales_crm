export const requireSiteAccess = () => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    // Master Admin has universal access across all sites
    if (req.user.role === 'master_admin') {
      return next();
    }

    // Determine target site ID from params, body, or query
    const targetSiteId =
      req.params.siteId ||
      req.params.id ||
      req.body?.siteId ||
      req.query.siteId;

    if (!targetSiteId) {
      return res.status(400).json({ message: 'Site ID is required for site-scoped operation' });
    }

    const assignedSitesStr = (req.user.assignedSiteIds || []).map((id) => id.toString());

    if (!assignedSitesStr.includes(targetSiteId.toString())) {
      return res.status(403).json({
        message: 'Security Violation: Access denied to site outside your assigned scope.',
      });
    }

    next();
  };
};

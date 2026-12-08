import AuditLog from '../models/AuditLog.js';

export function calculateDay(date = new Date()) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function logAudit({
  user,
  action,
  targetType,
  targetId = '',
  siteId = null,
  details,
  customDay = null,
  session,
  required = false,
}) {
  try {
    if (!user) return;
    const dayStr = customDay || calculateDay();
    
    const entry = new AuditLog({
      performedBy: user._id || user.id,
      userRole: user.role,
      userName: user.name || 'Unknown User',
      action,
      targetType,
      targetId: targetId ? targetId.toString() : '',
      siteId: siteId || null,
      details,
      day: dayStr,
      timestamp: new Date(),
    });
    return await entry.save({ session });
  } catch (error) {
    if (session || required) throw error;
    console.error('Audit Log Creation Error:', error);
  }
}

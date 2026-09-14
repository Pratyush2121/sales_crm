import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
  {
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userRole: { type: String, required: true },
    userName: { type: String, required: true },
    action: {
      type: String,
      required: true,
      enum: ['CREATE', 'UPDATE', 'DELETE', 'APPROVE', 'REJECT', 'TRANSFER'],
    },
    targetType: { type: String, required: true }, // e.g., Site, PaymentPhase, Request, Activity, InventoryItem, User, AuditLog
    targetId: { type: String },
    siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site' },
    details: { type: String, required: true },
    day: { type: String, required: true }, // e.g. "Day 1", "Day 2", or YYYY-MM-DD
    isCorrected: { type: Boolean, default: false },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export default mongoose.model('AuditLog', auditLogSchema);

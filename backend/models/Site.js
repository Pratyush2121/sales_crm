import mongoose from 'mongoose';

const siteSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    location: { type: String, required: true, trim: true },
    currentPaymentPhase: { type: String, default: 'Phase 1 - Initial Advance' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    assignedSupervisorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    assignedAdminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export default mongoose.model('Site', siteSchema);

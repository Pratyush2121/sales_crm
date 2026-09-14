import mongoose from 'mongoose';

const siteFinanceSchema = new mongoose.Schema(
  {
    siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    date: { type: Date, default: Date.now },
    material: { type: String, default: '', trim: true },
    amount: { type: Number, default: 0 },
    debitName: { type: String, default: '', trim: true },
    debitAmount: { type: Number, default: 0 },
    creditName: { type: String, default: '', trim: true },
    creditAmount: { type: Number, default: 0 },
    remark: { type: String, default: '', trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

export default mongoose.model('SiteFinance', siteFinanceSchema);

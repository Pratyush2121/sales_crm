import mongoose from 'mongoose';

const inventoryItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, default: 0 },
    unit: { type: String, required: true, default: 'units' },
    unitCost: { type: Number, required: true, default: 0 },
    ownerScope: {
      type: String,
      enum: ['MASTER', 'site'],
      default: 'MASTER',
    },
    siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', default: null },
    imageUrl: { type: String, default: '' },
    paidToName: { type: String, default: '', trim: true },
    debitBy: { type: String, default: '', trim: true },
    managedBy: { type: String, default: '', trim: true },
    paidAmount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export default mongoose.model('InventoryItem', inventoryItemSchema);

import mongoose from 'mongoose';

const inventoryTransferSchema = new mongoose.Schema(
  {
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    itemName: { type: String, required: true },
    fromScope: { type: String, default: 'MASTER' },
    toScope: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    quantity: { type: Number, required: true },
    unitCostAtTransfer: { type: Number, required: true },
    transferredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export default mongoose.model('InventoryTransfer', inventoryTransferSchema);

import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['supervisor', 'admin', 'master_admin'],
      required: true,
    },
    assignedSiteIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Site' }],
    isActive: { type: Boolean, default: true },
    refreshToken: { type: String, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Method to return sanitized user object (omit password & refreshToken)
userSchema.methods.toSafeObject = function () {
  const obj = this.toObject();
  delete obj.passwordHash;
  delete obj.refreshToken;
  return obj;
};

export default mongoose.model('User', userSchema);

import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String }, // legacy seeded Express users only; BetterAuth stores scrypt hashes in its account collection
    photo: { type: String, default: '' },
    role: { type: String, enum: ['admin', 'storeManager', 'customer'], default: 'customer' },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    managerStatus: { type: String, enum: ['none', 'pending', 'approved', 'rejected'], default: 'none' },
    isActive: { type: Boolean, default: true },
    assignedStore: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', default: null },
    phone: { type: String, default: '' },
    address: { type: String, default: '' },
    resetToken: { type: String, default: null },
    resetTokenExpires: { type: Date, default: null },
  },
  { timestamps: true }
);

const User = mongoose.models.User || mongoose.model('User', userSchema);
export default User;

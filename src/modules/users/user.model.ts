import mongoose, { Document, Schema, Types } from 'mongoose';

export type UserRole = 'admin' | 'donor' | 'volunteer';
export type UserStatus = 'active' | 'blocked';
export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';

export interface IUser extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  emailVerified: boolean;
  avatar: string;
  bloodGroup: BloodGroup;
  district: string;
  upazila: string;
  role: UserRole;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    emailVerified: { type: Boolean, default: false },
    avatar: { type: String, default: '' },
    bloodGroup: {
      type: String,
      enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
      default: 'O+',
      index: true,
    },
    district: { type: String, default: '', trim: true, index: true },
    upazila: { type: String, default: '', trim: true, index: true },
    role: {
      type: String,
      enum: ['admin', 'donor', 'volunteer'],
      default: 'donor',
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'blocked'],
      default: 'active',
      index: true,
    },
  },
  { timestamps: true, collection: 'users' },
);

userSchema.index({ status: 1, bloodGroup: 1, district: 1, upazila: 1 });
userSchema.index({ status: 1, district: 1, upazila: 1 });

export const UserModel = mongoose.models.User || mongoose.model<IUser>('User', userSchema);

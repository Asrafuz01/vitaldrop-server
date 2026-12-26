import mongoose, { Document, Schema, Types } from 'mongoose';
import type { BloodGroup } from '../users/user.model.js';

export type DonationStatus = 'pending' | 'inprogress' | 'done' | 'canceled';

export interface IDonationRequest extends Document {
  _id: Types.ObjectId;
  requesterId: Types.ObjectId;
  requesterName: string;
  requesterEmail: string;
  recipientName: string;
  recipientDistrict: string;
  recipientUpazila: string;
  hospitalName: string;
  fullAddress: string;
  bloodGroup: BloodGroup;
  donationDate: string; // YYYY-MM-DD
  donationTime: string; // HH:mm
  requestMessage: string;
  status: DonationStatus;
  donorId?: Types.ObjectId | null;
  donorName?: string;
  donorEmail?: string;
  createdAt: Date;
  updatedAt: Date;
}

const donationRequestSchema = new Schema<IDonationRequest>(
  {
    requesterId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    requesterName: { type: String, required: true, trim: true },
    requesterEmail: { type: String, required: true, trim: true, lowercase: true },
    recipientName: { type: String, required: true, trim: true },
    recipientDistrict: { type: String, required: true, trim: true, index: true },
    recipientUpazila: { type: String, required: true, trim: true, index: true },
    hospitalName: { type: String, required: true, trim: true },
    fullAddress: { type: String, required: true, trim: true },
    bloodGroup: {
      type: String,
      enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
      required: true,
      index: true,
    },
    donationDate: { type: String, required: true, trim: true, index: true },
    donationTime: { type: String, required: true, trim: true },
    requestMessage: { type: String, required: true, trim: true, maxlength: 1500 },
    status: {
      type: String,
      enum: ['pending', 'inprogress', 'done', 'canceled'],
      default: 'pending',
      index: true,
    },
    donorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    donorName: { type: String, default: '' },
    donorEmail: { type: String, default: '' },
  },
  { timestamps: true, collection: 'donationRequests' },
);

donationRequestSchema.index({ status: 1, createdAt: -1 });
donationRequestSchema.index({ requesterId: 1, createdAt: -1 });
donationRequestSchema.index({ recipientDistrict: 1, recipientUpazila: 1, status: 1 });

export const DonationRequestModel =
  mongoose.models.DonationRequest ||
  mongoose.model<IDonationRequest>('DonationRequest', donationRequestSchema);

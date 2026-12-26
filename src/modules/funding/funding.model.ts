import mongoose, { Document, Schema, Types } from 'mongoose';

export type FundingMethod = 'stripe' | 'sslcommerz';
export type FundingStatus = 'pending' | 'paid' | 'failed';

export interface IFunding extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  donorName: string;
  donorEmail: string;
  amount: number;
  method: FundingMethod;
  transactionId: string;
  status: FundingStatus;
  gatewayResponse?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const fundingSchema = new Schema<IFunding>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    donorName: { type: String, required: true, trim: true },
    donorEmail: { type: String, required: true, trim: true, lowercase: true },
    amount: { type: Number, required: true, min: 10 },
    method: { type: String, enum: ['stripe', 'sslcommerz'], required: true },
    transactionId: { type: String, required: true, unique: true, trim: true },
    status: {
      type: String,
      enum: ['pending', 'paid', 'failed'],
      default: 'pending',
      index: true,
    },
    gatewayResponse: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: 'fundings' },
);

export const FundingModel =
  mongoose.models.Funding || mongoose.model<IFunding>('Funding', fundingSchema);

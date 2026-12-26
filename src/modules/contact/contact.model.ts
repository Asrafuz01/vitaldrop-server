import mongoose, { Document, Schema } from 'mongoose';

export interface IContactMessage extends Document {
  fullName: string;
  phone: string;
  district: string;
  message: string;
  createdAt: Date;
}

const contactSchema = new Schema<IContactMessage>(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    district: { type: String, default: '', trim: true, maxlength: 80 },
    message: { type: String, required: true, trim: true, maxlength: 1200 },
  },
  { timestamps: true, collection: 'contactMessages' },
);

export const ContactMessageModel =
  mongoose.models.ContactMessage || mongoose.model<IContactMessage>('ContactMessage', contactSchema);

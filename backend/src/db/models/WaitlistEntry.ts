import mongoose, { Schema, Document } from 'mongoose';

export interface IWaitlistEntry extends Document {
  email: string;
  createdAt: Date;
}

const WaitlistEntrySchema = new Schema<IWaitlistEntry>({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  createdAt: { type: Date, default: Date.now },
});

export const WaitlistEntry = mongoose.model<IWaitlistEntry>('WaitlistEntry', WaitlistEntrySchema);

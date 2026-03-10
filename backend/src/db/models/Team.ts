import mongoose, { Schema, Document } from 'mongoose';

export interface TeamMember {
  userId: mongoose.Types.ObjectId;
  role: 'owner' | 'admin' | 'member';
  joinedAt: Date;
}

export interface TeamInvite {
  token: string;
  email: string;
  role: 'admin' | 'member';
  createdAt: Date;
  expiresAt: Date;
}

export interface ITeam extends Document {
  name: string;
  members: TeamMember[];
  invites: TeamInvite[];
  lemonSqueezySubscriptionId?: string;
  maxMembers: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const TeamMemberSchema = new Schema<TeamMember>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['owner', 'admin', 'member'], default: 'member' },
    joinedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const TeamInviteSchema = new Schema<TeamInvite>(
  {
    token: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, enum: ['admin', 'member'], default: 'member' },
    createdAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { _id: false },
);

const TeamSchema = new Schema<ITeam>(
  {
    name: { type: String, required: true, trim: true },
    members: { type: [TeamMemberSchema], default: [] },
    invites: { type: [TeamInviteSchema], default: [] },
    lemonSqueezySubscriptionId: { type: String, sparse: true },
    maxMembers: { type: Number, default: 10 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

// Index for looking up teams by member
TeamSchema.index({ 'members.userId': 1 });
// Index for invite tokens
TeamSchema.index({ 'invites.token': 1 });

export const Team = mongoose.model<ITeam>('Team', TeamSchema);

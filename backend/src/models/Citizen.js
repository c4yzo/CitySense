const mongoose = require('mongoose');
const { comparePassword } = require('../utils/password');

const citizenSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'citizens',
    timestamps: true,
  }
);

citizenSchema.methods.comparePassword = function compareCitizenPassword(candidatePassword) {
  return comparePassword(candidatePassword, this.passwordHash);
};

module.exports = mongoose.model('Citizen', citizenSchema);

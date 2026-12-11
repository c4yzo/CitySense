const mongoose = require('mongoose');
const { DEPARTMENT_CODES } = require('../config/categories');
const { comparePassword } = require('../utils/password');

const officialSchema = new mongoose.Schema(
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
    departmentCode: {
      type: String,
      required: true,
      enum: DEPARTMENT_CODES,
      index: true,
    },
    district: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    role: {
      type: String,
      enum: ['department_admin', 'official'],
      default: 'department_admin',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    collection: 'officials',
    timestamps: true,
  }
);

officialSchema.methods.comparePassword = function compareOfficialPassword(candidatePassword) {
  return comparePassword(candidatePassword, this.passwordHash);
};

module.exports = mongoose.model('Official', officialSchema);

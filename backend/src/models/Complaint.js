const mongoose = require('mongoose');
const { VALID_CATEGORIES, DEPARTMENT_CODES } = require('../config/categories');

const TICKET_STATUSES = Object.freeze([
  'Pending',
  'Assigned',
  'Verification Pending',
  'Resolved',
]);

const AI_VERIFICATION_STATUSES = Object.freeze([
  'AI_ACCEPTED',
  'USER_OVERRIDDEN',
  'MANUAL_NO_DETECTION',
  'MANUAL_AI_UNAVAILABLE',
]);

const reporterSubmissionSchema = new mongoose.Schema(
  {
    citizenId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Citizen',
      required: true,
    },
    note: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    imageUrl: {
      type: String,
      default: null,
    },
    reportedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const complaintSchema = new mongoose.Schema(
  {
    citizenId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Citizen',
      required: true,
      index: true,
    },
    // Tracks every citizen who submitted or merged into this issue for deduplication & notifications.
    reporters: {
      type: [reporterSubmissionSchema],
      default: [],
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    userCategory: {
      type: String,
      required: true,
      enum: VALID_CATEGORIES,
    },
    aiPredictedCategory: {
      type: String,
      enum: [...VALID_CATEGORIES, null],
      default: null,
    },
    aiConfidence: {
      type: Number,
      default: null,
      min: 0,
      max: 1,
    },
    aiVerificationStatus: {
      type: String,
      enum: AI_VERIFICATION_STATUSES,
      default: 'MANUAL_NO_DETECTION',
    },
    isCategoryConfirmed: {
      type: Boolean,
      default: false,
    },
    // GeoJSON Point format [longitude, latitude] for 2dsphere deduplication and heatmap queries.
    location: {
      type: {
        type: String,
        enum: ['Point'],
        required: true,
        default: 'Point',
      },
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator(coords) {
            if (!Array.isArray(coords) || coords.length !== 2) return false;
            const [lng, lat] = coords;
            return (
              Number.isFinite(lng) &&
              Number.isFinite(lat) &&
              lng >= -180 &&
              lng <= 180 &&
              lat >= -90 &&
              lat <= 90
            );
          },
          message: 'Location coordinates must be [longitude, latitude] within valid bounds.',
        },
      },
    },
    district: {
      type: String,
      trim: true,
      default: null,
      index: true,
    },
    locality: {
      type: String,
      trim: true,
      default: null,
    },
    isUrbanArea: {
      type: Boolean,
      default: false,
      index: true,
    },
    urbanZoneName: {
      type: String,
      trim: true,
      default: null,
    },
    beforeImageUrl: {
      type: String,
      default: null,
    },
    afterImageUrl: {
      type: String,
      default: null,
    },
    reportCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    severityScore: {
      type: Number,
      default: 0,
      min: 0,
    },
    assignedDepartment: {
      type: String,
      required: true,
      enum: DEPARTMENT_CODES,
      index: true,
    },
    assignedFieldWorker: {
      type: String,
      trim: true,
      default: null,
    },
    status: {
      type: String,
      enum: TICKET_STATUSES,
      default: 'Pending',
      index: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'complaints',
    timestamps: true,
  }
);

complaintSchema.index({ location: '2dsphere' });
complaintSchema.index({ assignedDepartment: 1, status: 1, severityScore: -1 });
complaintSchema.index({ citizenId: 1, createdAt: -1 });
complaintSchema.index({ 'reporters.citizenId': 1, createdAt: -1 });

const Complaint = mongoose.model('Complaint', complaintSchema);

module.exports = Complaint;
module.exports.TICKET_STATUSES = TICKET_STATUSES;
module.exports.AI_VERIFICATION_STATUSES = AI_VERIFICATION_STATUSES;

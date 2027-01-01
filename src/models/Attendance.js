const mongoose = require('mongoose');

const sessionSchema = new mongoose.Schema({
  checkIn: { type: Date, required: true },
  checkOut: { type: Date, default: null },
  durationSeconds: { type: Number, default: 0, min: 0 }
}, { _id: true });

const attendanceSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  date: { type: String, required: true, index: true },
  status: { type: String, enum: ['present', 'absent', 'late', 'leave', 'holiday', 'half-day'], default: 'present' },
  // One attendance record per employee per day, with any number of work sessions.
  sessions: { type: [sessionSchema], default: [] },
  halfDayLeave: { requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveRequest' }, from: Date, to: Date },
  // Legacy fields retained for compatibility: first check-in and final check-out.
  checkIn: { type: Date, default: null },
  checkOut: { type: Date, default: null },
  note: { type: String, default: '' },
  autoAbsent: Boolean,
  internNoon: Boolean,
  emailSummarySentAt: { type: Date, default: null },
  // Credited attendance duration can differ from the actual session duration.
  // Used by the flexible-session safety auto-checkout rule.
  creditedWorkingSeconds: { type: Number, default: 0, min: 0 },
  attendanceFraction: { type: Number, default: 1, min: 0, max: 1 },
  autoCheckoutReason: { type: String, default: '' }
}, { timestamps: true, optimisticConcurrency: true });
attendanceSchema.pre(['findOneAndUpdate','updateOne','updateMany'],function(){
  const update=this.getUpdate();
  if(!update||Array.isArray(update))return;
  // Upserts initialize version to 1; all other query updates invalidate stale documents.
  update.$inc={...update.$inc,__v:1};
  if(update.$setOnInsert)delete update.$setOnInsert.__v;
  this.setUpdate(update);
});
attendanceSchema.index({ employee: 1, date: 1 }, { unique: true });
attendanceSchema.index({ date: -1, status: 1 });
module.exports = mongoose.model('Attendance', attendanceSchema);

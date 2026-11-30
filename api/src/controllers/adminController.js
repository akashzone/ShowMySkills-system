import User from '../models/User.js';
import Internship from '../models/Internship.js';
import Application from '../models/Application.js';
import VerificationRequest from '../models/VerificationRequest.js';

export const adminController = {
  // Platform overview summary statistics
  getOverview: async (req, res, next) => {
    try {
      const [
        totalStudents,
        totalCompanies,
        totalColleges,
        totalInternships,
        activeInternships,
        totalApplications,
        pendingVerifications,
        recentUsers,
      ] = await Promise.all([
        User.countDocuments({ role: 'student' }),
        User.countDocuments({ role: 'company' }),
        User.countDocuments({ role: 'college' }),
        Internship.countDocuments(),
        Internship.countDocuments({ status: 'active' }),
        Application.countDocuments(),
        VerificationRequest.countDocuments({ status: 'pending' }),
        User.find({ role: 'student' })
          .select('name email college branch roleTag reputationScore profileIcon createdAt')
          .sort({ createdAt: -1 })
          .limit(6),
      ]);

      res.json({
        success: true,
        data: {
          metrics: {
            totalStudents,
            totalCompanies,
            totalColleges,
            totalInternships,
            activeInternships,
            totalApplications,
            pendingVerifications,
          },
          recentUsers,
        },
      });
    } catch (error) {
      next(error);
    }
  },

  // List users with search, role filter (all, student, company, admin), roleTag filter, pass-out year filter, status filter, and pagination
  getUsers: async (req, res, next) => {
    try {
      const {
        search,
        roleTag,
        role,
        graduationYear,
        status,
        page = 1,
        limit = 20,
      } = req.query;

      const filter = {};

      // 1. Role filter: when 'all', empty, or omitted, do not restrict role.
      // Colleges are not a selectable directory category; college accounts remain visible in All Users.
      if (role && role.toLowerCase() !== 'all') {
        const normalizedRole = role.toLowerCase().trim();
        const validRoles = ['student', 'company', 'admin'];
        if (validRoles.includes(normalizedRole)) {
          filter.role = normalizedRole;
        }
      }

      // 2. Student community tag filter (Regular Student vs Ambassador)
      if (roleTag && String(roleTag).toLowerCase() !== 'all') {
        const normalizedTag = String(roleTag).trim().toLowerCase();
        if (normalizedTag === 'regular student' || normalizedTag === 'regular') {
          // Legacy community values are grouped with regular students for safe display/filtering.
          filter.roleTag = {
            $in: ['Regular Student', 'Regular', 'Admin', 'Maintainer', 'Promoter', 'Contributor', null],
          };
        } else if (normalizedTag === 'ambassador') {
          filter.roleTag = 'Ambassador';
        }
      }

      // 3. Pass-out / graduation year filter. Uses the stored User.graduationYear
      // field, which is included in the safe admin-only directory projection below.
      if (graduationYear && String(graduationYear).toLowerCase() !== 'all') {
        if (
          graduationYear === 'missing' ||
          graduationYear === 'none' ||
          graduationYear === 'unspecified'
        ) {
          filter.graduationYear = { $in: [null, undefined, 0] };
        } else {
          const yearNum = parseInt(graduationYear, 10);
          if (!isNaN(yearNum)) {
            filter.graduationYear = yearNum;
          }
        }
      }

      // 4. Status filter (verified / unverified)
      let statusConditions = null;
      if (status && status !== 'All' && status !== 'all') {
        const normalizedStatus = status.toLowerCase().trim();
        if (normalizedStatus === 'verified') {
          statusConditions = [
            { emailVerified: true },
            { collegeIdVerified: true },
            { 'companyProfile.isVerified': true },
          ];
        } else if (normalizedStatus === 'unverified') {
          filter.emailVerified = false;
        }
      }

      // 5. Multi-field search
      let searchConditions = null;
      if (search && search.trim()) {
        const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escaped, 'i');
        searchConditions = [
          { name: regex },
          { email: regex },
          { phone: regex },
          { college: regex },
          { course: regex },
          { branch: regex },
          { 'companyProfile.companyName': regex },
          { 'companyProfile.industryType': regex },
          { 'collegeProfile.collegeName': regex },
          { headline: regex },
        ];
      }

      // Combine conditions cleanly
      if (statusConditions && searchConditions) {
        filter.$and = [
          { $or: statusConditions },
          { $or: searchConditions },
        ];
      } else if (statusConditions) {
        filter.$or = statusConditions;
      } else if (searchConditions) {
        filter.$or = searchConditions;
      }

      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
      const skip = (pageNum - 1) * limitNum;

      // Safe projection: strictly exclude passwords, tokens, reset OTPs, and refresh token secrets
      const [users, total] = await Promise.all([
        User.find(filter)
          .select('-password -refreshTokens -emailVerificationOtp -emailVerificationOtpExpires -passwordResetOtp -passwordResetOtpExpires')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limitNum),
        User.countDocuments(filter),
      ]);

      res.json({
        success: true,
        data: users,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum) || 1,
        },
      });
    } catch (error) {
      next(error);
    }
  },

  // Assign platform community tag to a student (Regular Student, Ambassador)
  updateRoleTag: async (req, res, next) => {
    try {
      const { id } = req.params;
      const { roleTag } = req.body;

      // Only allow essential student community tags: Regular Student and Ambassador.
      // Admin is strictly an account role, never a student community tag.
      let normalizedTag = roleTag;
      if (normalizedTag === 'Regular') {
        normalizedTag = 'Regular Student';
      }

      const validTags = ['Regular Student', 'Ambassador'];
      if (!validTags.includes(normalizedTag)) {
        return res.status(400).json({
          success: false,
          message: `Invalid student community tag. Admin is an account role, not a community tag. Valid student community honors are: ${validTags.join(', ')}`,
        });
      }

      const user = await User.findOneAndUpdate(
        { _id: id, role: 'student' },
        { $set: { roleTag: normalizedTag } },
        { new: true }
      ).select('-password -refreshTokens -emailVerificationOtp -emailVerificationOtpExpires -passwordResetOtp -passwordResetOtpExpires');

      if (!user) {
        const nonStudent = await User.findById(id).select('role');
        if (nonStudent && nonStudent.role !== 'student') {
          return res.status(400).json({
            success: false,
            message: `Cannot assign student community tag to account with role '${nonStudent.role}'. Community tags apply strictly to students.`,
          });
        }
        return res.status(404).json({ success: false, message: 'Student not found' });
      }

      res.json({
        success: true,
        message: `Student community tag updated to ${normalizedTag}`,
        data: user,
      });
    } catch (error) {
      next(error);
    }
  },

  // Moderate internship listing (approve, suspend, feature)
  moderateInternship: async (req, res, next) => {
    try {
      const { id } = req.params;
      const { status, isVerified, isFeatured } = req.body;

      const updateData = {};
      if (status) updateData.status = status;
      if (isVerified !== undefined) updateData.isVerified = isVerified;
      if (isFeatured !== undefined) updateData.isFeatured = isFeatured;

      const internship = await Internship.findByIdAndUpdate(
        id,
        { $set: updateData },
        { new: true }
      );

      if (!internship) {
        return res.status(404).json({ success: false, message: 'Internship not found' });
      }

      res.json({
        success: true,
        message: 'Internship moderation settings updated',
        data: internship,
      });
    } catch (error) {
      next(error);
    }
  },

  deleteInternship: async (req, res, next) => {
    try {
      const { id } = req.params;
      const internship = await Internship.findByIdAndDelete(id);
      if (!internship) {
        return res.status(404).json({ success: false, message: 'Internship not found' });
      }
      res.json({
        success: true,
        message: 'Internship posting removed successfully',
      });
    } catch (error) {
      next(error);
    }
  },

  // List verification audit requests
  getVerifications: async (req, res, next) => {
    try {
      const { status, search, type } = req.query;
      const filter = {};

      if (status && status !== 'all') {
        filter.status = status;
      }

      if (type) {
        filter.type = type;
      }

      if (search) {
        const regex = new RegExp(search, 'i');
        filter.$or = [
          { institution: regex },
          { department: regex },
          { docName: regex },
        ];
      }

      const requests = await VerificationRequest.find(filter)
        .populate('user', 'name email role college profileIcon')
        .sort({ createdAt: -1 });

      res.json({
        success: true,
        data: requests,
      });
    } catch (error) {
      next(error);
    }
  },

  // Review & approve/reject verification request
  reviewVerification: async (req, res, next) => {
    try {
      const { id } = req.params;
      const { status, rejectionReason } = req.body;

      if (!['approved', 'rejected'].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Status must be either 'approved' or 'rejected'",
        });
      }

      const request = await VerificationRequest.findByIdAndUpdate(
        id,
        {
          $set: {
            status,
            rejectionReason: rejectionReason || '',
            reviewedBy: req.user.id,
            reviewedAt: new Date(),
          },
        },
        { new: true }
      );

      if (!request) {
        return res.status(404).json({ success: false, message: 'Verification request not found' });
      }

      // If approved, update user model verification flags
      if (status === 'approved' && request.user) {
        await User.findByIdAndUpdate(request.user, {
          $set: {
            collegeIdVerified: true,
            collegeIdVerifiedAt: new Date(),
          },
        });
      }

      res.json({
        success: true,
        message: `Verification request ${status}`,
        data: request,
      });
    } catch (error) {
      next(error);
    }
  },

  // Telemetry and system analytics
  getAnalytics: async (req, res, next) => {
    try {
      const [studentCount, companyCount, activeInternships, totalApplications] = await Promise.all([
        User.countDocuments({ role: 'student' }),
        User.countDocuments({ role: 'company' }),
        Internship.countDocuments({ status: 'active' }),
        Application.countDocuments(),
      ]);

      const [shortlistedCount, interviewCount, acceptedCount, skillsAgg, collegeAgg] = await Promise.all([
        Application.countDocuments({ status: { $in: ['shortlisted', 'Shortlisted'] } }),
        Application.countDocuments({ status: { $in: ['interviewing', 'Interviewing'] } }),
        Application.countDocuments({ status: { $in: ['accepted', 'Offered', 'hired', 'Hired'] } }),
        User.aggregate([
          { $match: { role: 'student', primarySkills: { $exists: true, $ne: [] } } },
          { $unwind: '$primarySkills' },
          { $group: { _id: '$primarySkills', count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 5 },
        ]),
        User.aggregate([
          { $match: { role: 'student', college: { $exists: true, $ne: '' } } },
          { $group: { _id: '$college', verifiedStudents: { $sum: 1 }, avgScore: { $avg: '$reputationScore' } } },
          { $sort: { verifiedStudents: -1 } },
          { $limit: 5 },
        ]),
      ]);

      const shortlistRate = totalApplications > 0
        ? `${Math.round((shortlistedCount / totalApplications) * 100)}%`
        : '0%';

      const topSkills = skillsAgg.map((s) => ({
        skill: s._id,
        demand: Math.min(100, Math.round((s.count / (studentCount || 1)) * 100)),
        count: `${s.count} Candidates`,
      }));

      const collegeLeaderboard = collegeAgg.map((c, idx) => ({
        rank: idx + 1,
        name: c._id,
        verifiedStudents: c.verifiedStudents,
        hires: 0,
        score: Math.round(c.avgScore || 0),
      }));

      const funnel = totalApplications > 0
        ? [
            { stage: 'Applications Submitted', count: totalApplications, percent: '100%' },
            { stage: 'Recruiter Shortlisted', count: shortlistedCount, percent: `${Math.round((shortlistedCount / totalApplications) * 100)}%` },
            { stage: 'Interviews Scheduled', count: interviewCount, percent: `${Math.round((interviewCount / totalApplications) * 100)}%` },
            { stage: 'Offers & PPOs Accepted', count: acceptedCount, percent: `${Math.round((acceptedCount / totalApplications) * 100)}%` },
          ]
        : [];

      res.json({
        success: true,
        data: {
          kpi: {
            registeredStudents: studentCount,
            partnerCompanies: companyCount,
            activeInternships,
            totalApplications,
            shortlistRate,
          },
          topSkills,
          funnel,
          collegeLeaderboard,
        },
      });
    } catch (error) {
      next(error);
    }
  },
};

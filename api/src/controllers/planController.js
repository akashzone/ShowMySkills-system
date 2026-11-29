import mongoose from 'mongoose';
import { Plan, DEFAULT_PLANS } from '../models/Plan.js';

/**
 * Helper to ensure default plans exist in the database.
 */
async function ensureDefaultPlans() {
  if (mongoose.connection.readyState !== 1) return;
  try {
    const count = await Plan.countDocuments();
    if (count === 0) {
      const allDefaults = [
        ...DEFAULT_PLANS.student,
        ...DEFAULT_PLANS.company,
      ];
      await Plan.insertMany(allDefaults);
    }
  } catch (error) {
    // If DB is offline or mock mode, continue gracefully
  }
}

export const planController = {
  /**
   * Public / Authenticated read endpoint
   * GET /api/plans?role=student|company
   */
  getPlans: async (req, res) => {
    try {
      const { role } = req.query;
      const validRoles = ['student', 'company'];

      if (mongoose.connection.readyState !== 1) {
        return res.status(200).json({
          success: true,
          data: Plan.getDefaultPlans(role),
        });
      }

      await ensureDefaultPlans();

      const query = {};
      if (role && validRoles.includes(role.toLowerCase())) {
        query.role = role.toLowerCase();
      }

      let plans = await Plan.find(query).sort({ sortOrder: 1, createdAt: 1 }).lean();

      // If DB returned no plans (e.g. disconnected), fallback to static defaults
      if (!plans || plans.length === 0) {
        plans = Plan.getDefaultPlans(role);
      }

      return res.status(200).json({
        success: true,
        data: plans,
      });
    } catch (error) {
      // Safe fallback on database error
      const fallback = Plan.getDefaultPlans(req.query?.role);
      return res.status(200).json({
        success: true,
        data: fallback,
      });
    }
  },

  /**
   * Admin-only fetch all plans
   * GET /api/admin/plans
   */
  getAllAdminPlans: async (req, res) => {
    try {
      if (mongoose.connection.readyState !== 1) {
        return res.status(200).json({
          success: true,
          data: Plan.getDefaultPlans(),
        });
      }

      await ensureDefaultPlans();
      let plans = await Plan.find().sort({ role: 1, sortOrder: 1 }).lean();

      if (!plans || plans.length === 0) {
        plans = Plan.getDefaultPlans();
      }

      return res.status(200).json({
        success: true,
        data: plans,
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: 'Failed to retrieve plans',
        error: error.message,
      });
    }
  },

  /**
   * Admin-only update endpoint
   * PUT /api/admin/plans/:id
   */
  updatePlan: async (req, res) => {
    try {
      const { id } = req.params;
      const {
        name,
        badge,
        price,
        billingPeriod,
        description,
        features,
        isPopular,
        buttonText,
        sortOrder,
      } = req.body;

      // Validation
      const updates = {};
      if (typeof name === 'string' && name.trim()) updates.name = name.trim();
      if (typeof badge === 'string') updates.badge = badge.trim();
      if (typeof price === 'string') updates.price = price.trim();
      if (typeof billingPeriod === 'string') updates.billingPeriod = billingPeriod.trim();
      if (typeof description === 'string') updates.description = description.trim();
      if (typeof buttonText === 'string') updates.buttonText = buttonText.trim();
      if (typeof isPopular === 'boolean') updates.isPopular = isPopular;
      if (typeof sortOrder === 'number') updates.sortOrder = sortOrder;

      if (Array.isArray(features)) {
        updates.features = features
          .filter((f) => f && typeof f.text === 'string' && f.text.trim())
          .map((f) => ({
            text: f.text.trim(),
            included: Boolean(f.included),
            placeholder: Boolean(f.placeholder),
          }));
      }

      if (mongoose.connection.readyState !== 1) {
        return res.status(200).json({
          success: true,
          message: 'Plan successfully updated (offline/mock mode)',
          data: { _id: id, ...updates, updatedAt: new Date().toISOString() },
        });
      }

      let plan = null;
      // First attempt lookup by MongoDB ObjectId or string id
      if (id.match(/^[0-9a-fA-F]{24}$/)) {
        plan = await Plan.findByIdAndUpdate(id, updates, { new: true, runValidators: true });
      }

      // If not found by ObjectId, attempt match by planKey or create/upsert
      if (!plan) {
        plan = await Plan.findOneAndUpdate(
          { $or: [{ _id: id }, { planKey: id }] },
          updates,
          { new: true, runValidators: true }
        );
      }

      if (!plan) {
        return res.status(404).json({
          success: false,
          message: `Plan with identifier '${id}' not found.`,
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Plan successfully updated',
        data: plan,
      });
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: 'Failed to update plan',
        error: error.message,
      });
    }
  },

  /**
   * Admin-only reset endpoint
   * POST /api/admin/plans/reset
   */
  resetPlans: async (req, res) => {
    try {
      if (mongoose.connection.readyState !== 1) {
        return res.status(200).json({
          success: true,
          message: 'Plans successfully reset to default configuration (offline/mock mode)',
          data: Plan.getDefaultPlans(),
        });
      }

      await Plan.deleteMany({});
      const allDefaults = [
        ...DEFAULT_PLANS.student,
        ...DEFAULT_PLANS.company,
      ];
      const inserted = await Plan.insertMany(allDefaults);

      return res.status(200).json({
        success: true,
        message: 'Plans successfully reset to default configuration',
        data: inserted,
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: 'Failed to reset plans',
        error: error.message,
      });
    }
  },
};

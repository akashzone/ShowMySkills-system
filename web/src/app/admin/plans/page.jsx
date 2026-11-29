"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  CheckCircle,
  Plus,
  Trash2,
  Save,
  RotateCcw,
  ExternalLink,
  Sparkles,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import DashboardSidebar from "@/components/DashboardSidebar";
import DashboardHeader from "@/components/DashboardHeader";
import { planService, DEFAULT_PLANS } from "@/services/apiClient";
import { useAuth } from "@/hooks/useAuth";

export default function AdminPlansPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState("student"); // "student" | "company"
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const fetchPlans = async () => {
    setLoading(true);
    try {
      const data = await planService.getAllAdminPlans();
      if (Array.isArray(data) && data.length > 0) {
        setPlans(data);
      } else {
        setPlans([...DEFAULT_PLANS.student, ...DEFAULT_PLANS.company]);
      }
    } catch {
      setPlans([...DEFAULT_PLANS.student, ...DEFAULT_PLANS.company]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
  }, []);

  const currentRolePlans = plans.filter((p) => p.role === activeTab);

  const handleFieldChange = (planId, field, value) => {
    setPlans((prev) =>
      prev.map((p) => {
        if ((p._id && p._id === planId) || p.planKey === planId) {
          return { ...p, [field]: value };
        }
        return p;
      })
    );
  };

  const handleFeatureTextChange = (planId, featureIdx, text) => {
    setPlans((prev) =>
      prev.map((p) => {
        if ((p._id && p._id === planId) || p.planKey === planId) {
          const updatedFeatures = [...(p.features || [])];
          updatedFeatures[featureIdx] = {
            ...updatedFeatures[featureIdx],
            text,
          };
          return { ...p, features: updatedFeatures };
        }
        return p;
      })
    );
  };

  const handleFeatureToggle = (planId, featureIdx) => {
    setPlans((prev) =>
      prev.map((p) => {
        if ((p._id && p._id === planId) || p.planKey === planId) {
          const updatedFeatures = [...(p.features || [])];
          updatedFeatures[featureIdx] = {
            ...updatedFeatures[featureIdx],
            included: !updatedFeatures[featureIdx].included,
          };
          return { ...p, features: updatedFeatures };
        }
        return p;
      })
    );
  };

  const handleAddFeature = (planId) => {
    setPlans((prev) =>
      prev.map((p) => {
        if ((p._id && p._id === planId) || p.planKey === planId) {
          const updatedFeatures = [
            ...(p.features || []),
            { text: "New feature description", included: true, placeholder: false },
          ];
          return { ...p, features: updatedFeatures };
        }
        return p;
      })
    );
  };

  const handleRemoveFeature = (planId, featureIdx) => {
    setPlans((prev) =>
      prev.map((p) => {
        if ((p._id && p._id === planId) || p.planKey === planId) {
          const updatedFeatures = (p.features || []).filter((_, i) => i !== featureIdx);
          return { ...p, features: updatedFeatures };
        }
        return p;
      })
    );
  };

  const handleSavePlan = async (plan) => {
    const id = plan._id || plan.planKey;
    setSavingKey(id);
    setFeedback(null);

    try {
      await planService.updatePlan(id, {
        name: plan.name,
        badge: plan.badge,
        price: plan.price,
        billingPeriod: plan.billingPeriod,
        description: plan.description,
        features: plan.features,
        isPopular: plan.isPopular,
        buttonText: plan.buttonText,
        sortOrder: plan.sortOrder,
      });

      setFeedback({
        type: "success",
        message: `${plan.name} (${plan.role}) updated successfully!`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err.message || "Failed to save plan changes",
      });
    } finally {
      setSavingKey(null);
      setTimeout(() => setFeedback(null), 4000);
    }
  };

  const handleResetDefaults = async () => {
    if (!confirm("Are you sure you want to reset all plans to default configurations?")) {
      return;
    }
    setLoading(true);
    try {
      await planService.resetPlans();
      await fetchPlans();
      setFeedback({
        type: "success",
        message: "All plans reset to system default values.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: "Failed to reset plans: " + err.message,
      });
    } finally {
      setLoading(false);
      setTimeout(() => setFeedback(null), 4000);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F9F9] flex">
      <DashboardSidebar />

      <div className="flex-1 md:ml-[220px] ml-0 flex flex-col min-h-screen relative">
        <DashboardHeader
          title="Subscription & Plan Manager"
          subtitle="Configure pricing, badges, and feature lists for student and company membership tiers"
        />

        <main className="flex-1 p-4 sm:p-8 max-w-7xl mx-auto w-full">
          {/* Header Action Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("student")}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  activeTab === "student"
                    ? "bg-[#4B9C93] text-white shadow-sm"
                    : "bg-white text-gray-600 hover:bg-gray-100 border border-gray-200"
                }`}
              >
                Student Plans (3)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("company")}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  activeTab === "company"
                    ? "bg-[#4B9C93] text-white shadow-sm"
                    : "bg-white text-gray-600 hover:bg-gray-100 border border-gray-200"
                }`}
              >
                Company Plans (3)
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Link
                href={activeTab === "company" ? "/company/plans" : "/student/plans"}
                target="_blank"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors shadow-2xs"
              >
                <span>Live Preview</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Defaults</span>
              </button>
            </div>
          </div>

          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`mb-6 p-4 rounded-2xl flex items-center gap-3 text-xs sm:text-sm font-medium ${
                feedback.type === "success"
                  ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                  : "bg-red-50 border border-red-200 text-red-800"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Plan Editor Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {currentRolePlans.map((plan) => {
              const planId = plan._id || plan.planKey;
              const isSaving = savingKey === planId;

              return (
                <div
                  key={planId}
                  className="bg-white rounded-3xl border border-gray-200 shadow-xs p-6 flex flex-col justify-between"
                >
                  <div className="space-y-4">
                    {/* Header: Plan Name and Badge */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          Plan Name
                        </label>
                        <input
                          type="text"
                          value={plan.name || ""}
                          onChange={(e) =>
                            handleFieldChange(planId, "name", e.target.value)
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-gray-200 text-sm font-bold text-gray-900 focus:outline-hidden focus:ring-2 focus:ring-[#4B9C93]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          Badge Label
                        </label>
                        <input
                          type="text"
                          value={plan.badge || ""}
                          placeholder="e.g. Starter"
                          onChange={(e) =>
                            handleFieldChange(planId, "badge", e.target.value)
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 focus:outline-hidden focus:ring-2 focus:ring-[#4B9C93]"
                        />
                      </div>
                    </div>

                    {/* Price and Billing Period */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          Price Display
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-2 text-xs font-bold text-gray-400">
                            ₹
                          </span>
                          <input
                            type="text"
                            value={plan.price || ""}
                            placeholder="0 or ___"
                            onChange={(e) =>
                              handleFieldChange(
                                planId,
                                "price",
                                e.target.value.replace(/^₹/, "")
                              )
                            }
                            className="w-full pl-6 pr-3 py-1.5 rounded-lg border border-gray-200 text-sm font-extrabold text-gray-900 focus:outline-hidden focus:ring-2 focus:ring-[#4B9C93]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          Billing Period
                        </label>
                        <input
                          type="text"
                          value={plan.billingPeriod || ""}
                          placeholder="Forever or / month"
                          onChange={(e) =>
                            handleFieldChange(planId, "billingPeriod", e.target.value)
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 focus:outline-hidden focus:ring-2 focus:ring-[#4B9C93]"
                        />
                      </div>
                    </div>

                    {/* Description */}
                    <div>
                      <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                        Description
                      </label>
                      <textarea
                        rows={2}
                        value={plan.description || ""}
                        onChange={(e) =>
                          handleFieldChange(planId, "description", e.target.value)
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-gray-200 text-xs sm:text-sm text-gray-700 focus:outline-hidden focus:ring-2 focus:ring-[#4B9C93]"
                      />
                    </div>

                    {/* Button Text & Popular Flag */}
                    <div className="grid grid-cols-2 gap-3 items-center">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          CTA Button Text
                        </label>
                        <input
                          type="text"
                          value={plan.buttonText || ""}
                          onChange={(e) =>
                            handleFieldChange(planId, "buttonText", e.target.value)
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-800"
                        />
                      </div>
                      <div className="flex items-center gap-2 pt-4">
                        <input
                          type="checkbox"
                          id={`pop-${planId}`}
                          checked={Boolean(plan.isPopular)}
                          onChange={(e) =>
                            handleFieldChange(planId, "isPopular", e.target.checked)
                          }
                          className="w-4 h-4 text-[#4B9C93] rounded-sm focus:ring-[#4B9C93]"
                        />
                        <label
                          htmlFor={`pop-${planId}`}
                          className="text-xs font-bold text-gray-700 cursor-pointer"
                        >
                          Highlight / Popular
                        </label>
                      </div>
                    </div>

                    {/* Features List Section */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                          Features Matrix ({plan.features?.length || 0})
                        </label>
                        <button
                          type="button"
                          onClick={() => handleAddFeature(planId)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4B9C93] hover:underline cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Row</span>
                        </button>
                      </div>

                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {plan.features?.map((f, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-2 p-1.5 rounded-xl bg-gray-50 border border-gray-100"
                          >
                            <input
                              type="checkbox"
                              checked={f.included}
                              onChange={() => handleFeatureToggle(planId, idx)}
                              title="Toggle Included (Check) vs Not Included (Dash)"
                              className="w-4 h-4 text-[#4B9C93] rounded-sm focus:ring-[#4B9C93] cursor-pointer"
                            />
                            <input
                              type="text"
                              value={f.text}
                              onChange={(e) =>
                                handleFeatureTextChange(planId, idx, e.target.value)
                              }
                              className="flex-1 px-2 py-1 text-xs rounded-lg border border-gray-200 bg-white text-gray-800 focus:outline-hidden focus:ring-1 focus:ring-[#4B9C93]"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveFeature(planId, idx)}
                              className="p-1 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                              title="Remove Feature"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Save Plan Button */}
                  <div className="mt-6 pt-4 border-t border-gray-100">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleSavePlan(plan)}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-[#4B9C93] hover:bg-[#3D867E] text-white transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                    >
                      <Save className="w-4 h-4" />
                      <span>{isSaving ? "Saving..." : `Save ${plan.name} Plan`}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      </div>
    </div>
  );
}

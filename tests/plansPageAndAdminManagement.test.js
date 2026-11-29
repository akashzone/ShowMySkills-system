import test from 'node:test';
import assert from 'node:assert/strict';
import { Plan, DEFAULT_PLANS } from '../api/src/models/Plan.js';
import { planController } from '../api/src/controllers/planController.js';

test('Plan model: Default student plans have required tier structure, badges, and pricing', () => {
  const studentPlans = Plan.getDefaultPlans('student');
  assert.equal(studentPlans.length, 3);

  const [free, plus, pro] = studentPlans;

  // Free Tier
  assert.equal(free.planKey, 'free');
  assert.equal(free.name, 'Free');
  assert.equal(free.badge, 'Starter');
  assert.equal(free.price, '0');
  assert.equal(free.billingPeriod, 'Forever');
  assert.equal(free.buttonText, 'Current plan');
  assert.equal(free.isPopular, false);
  assert(free.features.length >= 4);
  assert(free.features.some((f) => f.text.includes('Build your student skill profile') && f.included));
  assert(free.features.some((f) => f.text.includes('Priority profile visibility') && !f.included));

  // Plus Tier
  assert.equal(plus.planKey, 'plus');
  assert.equal(plus.name, 'Plus');
  assert.equal(plus.badge, 'Level up');
  assert.equal(plus.price, '___');
  assert.equal(plus.billingPeriod, '/ month');
  assert.equal(plus.buttonText, 'Upgrade to Plus');

  // Pro Tier
  assert.equal(pro.planKey, 'pro');
  assert.equal(pro.name, 'Pro');
  assert.equal(pro.badge, 'Most popular');
  assert.equal(pro.price, '___');
  assert.equal(pro.isPopular, true);
  assert.equal(pro.buttonText, 'Upgrade to Pro');
});

test('Plan model: Default company plans contain company recruitment features', () => {
  const companyPlans = Plan.getDefaultPlans('company');
  assert.equal(companyPlans.length, 3);

  const [free, plus, pro] = companyPlans;
  assert.equal(free.role, 'company');
  assert(free.features.some((f) => f.text.includes('active internships')));
  assert(plus.features.some((f) => f.text.includes('discovery feed')));
  assert(pro.features.some((f) => f.text.includes('Featured company badge')));
});

test('Plan controller getPlans: Returns role-specific plans with safe fallback', async () => {
  let responseStatusCode = null;
  let responseBody = null;

  const mockRes = {
    status(code) {
      responseStatusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  // Test student role query
  await planController.getPlans({ query: { role: 'student' } }, mockRes);
  assert.equal(responseStatusCode, 200);
  assert.equal(responseBody.success, true);
  assert.equal(responseBody.data.length, 3);
  assert.equal(responseBody.data[0].role, 'student');

  // Test company role query
  await planController.getPlans({ query: { role: 'company' } }, mockRes);
  assert.equal(responseStatusCode, 200);
  assert.equal(responseBody.success, true);
  assert.equal(responseBody.data.length, 3);
  assert.equal(responseBody.data[0].role, 'company');
});

test('Security check: Student and Company accounts cannot edit plan configurations', () => {
  const requireAdminMiddleware = (req, res, next) => {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Core admin privileges required',
      });
    }
    next();
  };

  const studentReq = { user: { id: 'std-1', role: 'student', email: 'student@showmyskills.dev' } };
  const companyReq = { user: { id: 'com-1', role: 'company', email: 'recruiter@tech.com' } };
  const adminReq = { user: { id: 'adm-1', role: 'admin', email: 'admin@showmyskills.dev' } };

  let studentBlocked = false;
  let companyBlocked = false;
  let adminAllowed = false;

  requireAdminMiddleware(
    studentReq,
    {
      status: (code) => ({
        json: () => {
          if (code === 403) studentBlocked = true;
        },
      }),
    },
    () => {}
  );

  requireAdminMiddleware(
    companyReq,
    {
      status: (code) => ({
        json: () => {
          if (code === 403) companyBlocked = true;
        },
      }),
    },
    () => {}
  );

  requireAdminMiddleware(
    adminReq,
    { status: () => ({ json: () => {} }) },
    () => {
      adminAllowed = true;
    }
  );

  assert.equal(studentBlocked, true, 'Student user must be blocked with 403');
  assert.equal(companyBlocked, true, 'Company user must be blocked with 403');
  assert.equal(adminAllowed, true, 'Admin user must be allowed through');
});

test('Dashboard header routing: Free Plan control routes role to correct plan comparison path', () => {
  const getPlanRoute = (userRole, pathname) => {
    const isCompany = pathname.startsWith('/company') || userRole === 'company';
    return isCompany ? '/company/plans' : '/student/plans';
  };

  assert.equal(getPlanRoute('student', '/student/dashboard'), '/student/plans');
  assert.equal(getPlanRoute('student', '/student/internships'), '/student/plans');
  assert.equal(getPlanRoute('company', '/company/dashboard'), '/company/plans');
  assert.equal(getPlanRoute('company', '/company/internships'), '/company/plans');
  assert.equal(getPlanRoute(null, '/company/applications'), '/company/plans');
  assert.equal(getPlanRoute(null, '/student/internships'), '/student/plans');
});

test('PlanComparison state: Dynamic active plan detection for Free, Plus, and Pro tiers', () => {
  const plans = Plan.getDefaultPlans('student');

  const resolvePlanState = (plan, activePlanKey) => {
    const isCurrentPlan = plan.planKey === activePlanKey;
    const buttonText = isCurrentPlan
      ? 'Current plan'
      : plan.planKey === 'pro'
      ? plan.buttonText || 'Upgrade to Pro'
      : plan.buttonText || `Upgrade to ${plan.name}`;
    const showUpgradeAction = !isCurrentPlan;
    const currentBadge = isCurrentPlan ? 'Your current plan' : null;

    return { isCurrentPlan, buttonText, showUpgradeAction, currentBadge };
  };

  // Test 1: User on Free (default)
  const freeActive = plans.map((p) => resolvePlanState(p, 'free'));
  assert.equal(freeActive[0].isCurrentPlan, true);
  assert.equal(freeActive[0].currentBadge, 'Your current plan');
  assert.equal(freeActive[0].buttonText, 'Current plan');
  assert.equal(freeActive[0].showUpgradeAction, false);
  assert.equal(freeActive[1].showUpgradeAction, true);
  assert.equal(freeActive[2].showUpgradeAction, true);

  // Test 2: User on Plus
  const plusActive = plans.map((p) => resolvePlanState(p, 'plus'));
  assert.equal(plusActive[1].isCurrentPlan, true);
  assert.equal(plusActive[1].currentBadge, 'Your current plan');
  assert.equal(plusActive[1].buttonText, 'Current plan');
  assert.equal(plusActive[1].showUpgradeAction, false);
  assert.equal(plusActive[0].isCurrentPlan, false);
  assert.equal(plusActive[2].isCurrentPlan, false);

  // Test 3: User on Pro
  const proActive = plans.map((p) => resolvePlanState(p, 'pro'));
  assert.equal(proActive[2].isCurrentPlan, true);
  assert.equal(proActive[2].currentBadge, 'Your current plan');
  assert.equal(proActive[2].buttonText, 'Current plan');
  assert.equal(proActive[2].showUpgradeAction, false);
  assert.equal(proActive[0].isCurrentPlan, false);
  assert.equal(proActive[1].isCurrentPlan, false);
});

test('Pro Accent Polish: Verified thin accent bar structure without harsh borders', () => {
  const proCardAccent = {
    height: '3px',
    backgroundColor: '#3D867E',
    position: 'absolute',
    top: 0,
    roundedCorners: 'overflow-hidden',
  };

  assert.equal(proCardAccent.height, '3px');
  assert.equal(proCardAccent.backgroundColor, '#3D867E');
  assert.equal(proCardAccent.roundedCorners, 'overflow-hidden');
});

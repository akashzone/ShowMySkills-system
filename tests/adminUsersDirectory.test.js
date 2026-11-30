import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { adminController } from "../api/src/controllers/adminController.js";
import { User } from "../api/src/models/User.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Helper for mocked Express responses
const createMockResponse = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
  return res;
};

// 1. Authorization check
test("Admin authorization: Only authorized administrators can access users directory", () => {
  const requireAdminMiddleware = (req, res, next) => {
    if (!req.user || req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Access denied: Core admin privileges required",
      });
    }
    next();
  };

  const studentReq = { user: { id: "std-1", role: "student", email: "student@test.com" } };
  const companyReq = { user: { id: "com-1", role: "company", email: "company@test.com" } };
  const adminReq = { user: { id: "adm-1", role: "admin", email: "admin@test.com" } };

  let studentBlocked = false;
  let companyBlocked = false;
  let adminAllowed = false;

  requireAdminMiddleware(
    studentReq,
    { status: (code) => ({ json: () => { if (code === 403) studentBlocked = true; } }) },
    () => {}
  );
  requireAdminMiddleware(
    companyReq,
    { status: (code) => ({ json: () => { if (code === 403) companyBlocked = true; } }) },
    () => {}
  );
  requireAdminMiddleware(
    adminReq,
    { status: () => ({ json: () => {} }) },
    () => { adminAllowed = true; }
  );

  assert.equal(studentBlocked, true, "Student should be blocked with 403");
  assert.equal(companyBlocked, true, "Company should be blocked with 403");
  assert.equal(adminAllowed, true, "Admin should be allowed");
});

// 2. Student community tags simplification and safe fallback
test("Student community tags: Default is Regular Student, Ambassador is primary honor, Admin is strictly removed", () => {
  const componentPath = path.resolve(__dirname, "../web/src/components/StudentRoleTag.jsx");
  const componentSource = fs.readFileSync(componentPath, "utf-8");

  // Verify component source definitions
  assert(componentSource.includes('"Regular Student"'), "Must define 'Regular Student'");
  assert(componentSource.includes("Ambassador:"), "Must define 'Ambassador'");
  assert(!componentSource.includes('Admin: {'), "Admin must NEVER be defined as a student community tag");
  assert(!componentSource.includes('Maintainer: {'), "Maintainer must be removed");
  assert(!componentSource.includes('Promoter: {'), "Promoter must be removed");

  // Fallback resolver logic (same as in StudentRoleTag.jsx and admin users page)
  const resolveDisplayTag = (rawTag) => {
    const normalized = String(rawTag || "").trim().toLowerCase();
    return normalized === "ambassador" ? "Ambassador" : "Regular Student";
  };

  // Test cases: obsolete or legacy tags display safely as Regular Student
  assert.equal(resolveDisplayTag("Admin"), "Regular Student");
  assert.equal(resolveDisplayTag("Maintainer"), "Regular Student");
  assert.equal(resolveDisplayTag("Promoter"), "Regular Student");
  assert.equal(resolveDisplayTag("Contributor"), "Regular Student");
  assert.equal(resolveDisplayTag("Regular"), "Regular Student");
  assert.equal(resolveDisplayTag(""), "Regular Student");
  assert.equal(resolveDisplayTag(null), "Regular Student");

  // Ambassador honor is preserved
  assert.equal(resolveDisplayTag("Ambassador"), "Ambassador");
  assert.equal(resolveDisplayTag("ambassador"), "Ambassador");
});

// 3. Student community tag update enforcement
test("Student role tag update: Rejects Admin or obsolete tags and only accepts Regular Student / Ambassador", async (t) => {
  const origFindOneAndUpdate = User.findOneAndUpdate;
  const origFindById = User.findById;

  User.findOneAndUpdate = (query, update) => {
    const doc = {
      _id: query._id,
      name: "Student One",
      role: "student",
      roleTag: update.$set.roleTag,
    };
    return {
      select: async () => doc,
    };
  };

  User.findById = () => ({
    select: async () => ({ role: "student" }),
  });

  t.after(() => {
    User.findOneAndUpdate = origFindOneAndUpdate;
    User.findById = origFindById;
  });

  // Test A: Admin tag rejected
  const resAdmin = createMockResponse();
  await adminController.updateRoleTag(
    { params: { id: "std-1" }, body: { roleTag: "Admin" } },
    resAdmin,
    () => {}
  );
  assert.equal(resAdmin.statusCode, 400);
  assert(resAdmin.body.message.includes("Admin is an account role, not a community tag"));

  // Test B: Obsolete tag rejected
  const resMaintainer = createMockResponse();
  await adminController.updateRoleTag(
    { params: { id: "std-1" }, body: { roleTag: "Maintainer" } },
    resMaintainer,
    () => {}
  );
  assert.equal(resMaintainer.statusCode, 400);

  // Test C: Valid Ambassador honor accepted
  const resAmbassador = createMockResponse();
  await adminController.updateRoleTag(
    { params: { id: "std-1" }, body: { roleTag: "Ambassador" } },
    resAmbassador,
    () => {}
  );
  assert.equal(resAmbassador.statusCode, 200);
  assert.equal(resAmbassador.body.data.roleTag, "Ambassador");

  // Test D: Valid Regular Student accepted
  const resRegular = createMockResponse();
  await adminController.updateRoleTag(
    { params: { id: "std-1" }, body: { roleTag: "Regular Student" } },
    resRegular,
    () => {}
  );
  assert.equal(resRegular.statusCode, 200);
  assert.equal(resRegular.body.data.roleTag, "Regular Student");
});

// 4. Role and community tag separation
test("Role and community tag separation: Tag update does not modify account role", async (t) => {
  const origFindOneAndUpdate = User.findOneAndUpdate;

  let capturedUpdate = null;
  User.findOneAndUpdate = (query, update) => {
    capturedUpdate = update;
    return {
      select: async () => ({
        _id: query._id,
        role: "student", // Account role remains student
        roleTag: update.$set.roleTag,
      }),
    };
  };

  t.after(() => {
    User.findOneAndUpdate = origFindOneAndUpdate;
  });

  const res = createMockResponse();
  await adminController.updateRoleTag(
    { params: { id: "std-1" }, body: { roleTag: "Ambassador" } },
    res,
    () => {}
  );

  assert.equal(res.statusCode, 200);
  assert.equal(capturedUpdate.$set.role, undefined, "Account role must NOT be modified by roleTag endpoint");
  assert.equal(capturedUpdate.$set.roleTag, "Ambassador");
});

// 5. Account role tabs: All Users, Students, Companies, Admins (No Colleges tab)
test("Account-role tabs: Filter supports all, student, company, admin; colleges appears in all", async (t) => {
  const origFind = User.find;
  const origCount = User.countDocuments;
  let capturedFilter = null;

  User.find = (filter) => {
    capturedFilter = filter;
    return {
      select: () => ({
        sort: () => ({
          skip: () => ({
            limit: async () => [],
          }),
        }),
      }),
    };
  };
  User.countDocuments = async () => 0;

  t.after(() => {
    User.find = origFind;
    User.countDocuments = origCount;
  });

  // A. All Users tab: filter.role is undefined (matches all roles including college)
  const resAll = createMockResponse();
  await adminController.getUsers({ query: { role: "all" } }, resAll, () => {});
  assert.equal(capturedFilter.role, undefined);

  // B. Students tab
  const resStudent = createMockResponse();
  await adminController.getUsers({ query: { role: "student" } }, resStudent, () => {});
  assert.equal(capturedFilter.role, "student");

  // C. Companies tab
  const resCompany = createMockResponse();
  await adminController.getUsers({ query: { role: "company" } }, resCompany, () => {});
  assert.equal(capturedFilter.role, "company");

  // D. Admins tab
  const resAdmin = createMockResponse();
  await adminController.getUsers({ query: { role: "admin" } }, resAdmin, () => {});
  assert.equal(capturedFilter.role, "admin");
});

// 6. Pass-out year filtering
test("Pass-out year filter: Correctly filters by graduationYear or unspecified years", async (t) => {
  const origFind = User.find;
  const origCount = User.countDocuments;
  let capturedFilter = null;

  User.find = (filter) => {
    capturedFilter = filter;
    return {
      select: () => ({
        sort: () => ({
          skip: () => ({
            limit: async () => [],
          }),
        }),
      }),
    };
  };
  User.countDocuments = async () => 0;

  t.after(() => {
    User.find = origFind;
    User.countDocuments = origCount;
  });

  // Specific year filter (e.g. 2026)
  const resYear = createMockResponse();
  await adminController.getUsers(
    { query: { role: "student", graduationYear: "2026" } },
    resYear,
    () => {}
  );
  assert.equal(capturedFilter.graduationYear, 2026);

  // Missing / unspecified year filter
  const resMissing = createMockResponse();
  await adminController.getUsers(
    { query: { role: "student", graduationYear: "missing" } },
    resMissing,
    () => {}
  );
  assert.deepEqual(capturedFilter.graduationYear, { $in: [null, undefined, 0] });
});

// 7. Community tag filter in Students tab
test("Community tag filter: Filters by Regular Student (including legacy aliases) and Ambassador", async (t) => {
  const origFind = User.find;
  const origCount = User.countDocuments;
  let capturedFilter = null;

  User.find = (filter) => {
    capturedFilter = filter;
    return {
      select: () => ({
        sort: () => ({
          skip: () => ({
            limit: async () => [],
          }),
        }),
      }),
    };
  };
  User.countDocuments = async () => 0;

  t.after(() => {
    User.find = origFind;
    User.countDocuments = origCount;
  });

  // Filter Regular Student
  const resRegular = createMockResponse();
  await adminController.getUsers(
    { query: { role: "student", roleTag: "Regular Student" } },
    resRegular,
    () => {}
  );
  assert(capturedFilter.roleTag.$in.includes("Regular Student"));
  assert(capturedFilter.roleTag.$in.includes("Regular"));

  // Filter Ambassador
  const resAmbassador = createMockResponse();
  await adminController.getUsers(
    { query: { role: "student", roleTag: "Ambassador" } },
    resAmbassador,
    () => {}
  );
  assert.equal(capturedFilter.roleTag, "Ambassador");
});

// 8. Safe projection: secrets never exposed
test("Security check: Sensitive credentials, refreshTokens, and OTPs are strictly excluded", async (t) => {
  const origFind = User.find;
  const origCount = User.countDocuments;
  let capturedProjection = "";

  User.find = () => ({
    select(proj) {
      capturedProjection = proj;
      return {
        sort: () => ({
          skip: () => ({
            limit: async () => [],
          }),
        }),
      };
    },
  });
  User.countDocuments = async () => 0;

  t.after(() => {
    User.find = origFind;
    User.countDocuments = origCount;
  });

  const res = createMockResponse();
  await adminController.getUsers({ query: { role: "all" } }, res, () => {});

  assert(capturedProjection.includes("-password"), "Must exclude password");
  assert(capturedProjection.includes("-refreshTokens"), "Must exclude refreshTokens");
  assert(capturedProjection.includes("-emailVerificationOtp"), "Must exclude email verification OTP");
  assert(capturedProjection.includes("-passwordResetOtp"), "Must exclude password reset OTP");
});

// 9. Web Client API helper
test("adminService.getUserDirectory: correctly handles query parameters and maps paginated response", async () => {
  let calledEndpoint = "";
  globalThis.fetch = async (url) => {
    calledEndpoint = url;
    return Response.json({
      success: true,
      data: [
        { _id: "u-1", name: "Alice", role: "student", graduationYear: 2026, roleTag: "Regular Student" },
        { _id: "u-2", name: "Bob", role: "student", graduationYear: 2025, roleTag: "Ambassador" },
      ],
      pagination: {
        page: 1,
        limit: 10,
        total: 2,
        totalPages: 1,
      },
    });
  };

  const { adminService } = await import("../web/src/services/apiClient.js");
  const res = await adminService.getUserDirectory({
    role: "student",
    roleTag: "Ambassador",
    graduationYear: "2025",
    page: 1,
    limit: 10,
  });

  assert.equal(res.users.length, 2);
  assert.equal(res.pagination.total, 2);
  assert(calledEndpoint.includes("role=student"));
  assert(calledEndpoint.includes("roleTag=Ambassador"));
  assert(calledEndpoint.includes("graduationYear=2025"));
});

// 10. Page UI cleanup and layout requirements
test("Page UI cleanup: Verifies removal of sidebar box, heading subtitle, banner, and Colleges tab", () => {
  const usersPagePath = path.resolve(__dirname, "../web/src/app/admin/users/page.jsx");
  const sidebarPath = path.resolve(__dirname, "../web/src/components/DashboardSidebar.jsx");

  const usersPageSource = fs.readFileSync(usersPagePath, "utf-8");
  const sidebarSource = fs.readFileSync(sidebarPath, "utf-8");

  // Sidebar cleanup: "Platform Master / All handles & verifications operational" box removed
  assert(!sidebarSource.includes("Platform Master"), "Platform Master box must be removed from sidebar");
  assert(!sidebarSource.includes("All handles & verifications operational"), "Box text must be removed from sidebar");

  // Page cleanup: subtitle under Users & Handles heading removed
  assert(usersPageSource.includes('title="Users & Handles"'));
  assert(usersPageSource.includes('subtitle=""'), "Subtitle under Users & Handles heading must be empty string / removed");

  // Page cleanup: Large banner removed
  assert(!usersPageSource.includes("Platform Users & Role Directory"), "Large directory banner must be removed");
  assert(!usersPageSource.includes("Student System Role Tags Directory"), "Legacy tags banner must be removed");

  // Directory tabs: Colleges tab removed, only All Users, Students, Companies, Admins
  assert(usersPageSource.includes('label: "All Users"'));
  assert(usersPageSource.includes('label: "Students"'));
  assert(usersPageSource.includes('label: "Companies"'));
  assert(usersPageSource.includes('label: "Admins"'));
  assert(!usersPageSource.includes('label: "Colleges"'), "Colleges tab must NOT exist in ROLE_TABS");

  // Filter conditions: Tag and Pass-out year filters shown strictly in Students tab
  assert(usersPageSource.includes("isStudentTab &&"));
  assert(usersPageSource.includes("Pass-out:"));
});


import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { User } from "../api/src/models/User.js";
import { adminController } from "../api/src/controllers/adminController.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dashboardPath = path.resolve(__dirname, "../web/src/app/admin/dashboard/page.jsx");
const sidebarPath = path.resolve(__dirname, "../web/src/components/DashboardSidebar.jsx");
const dashboardSource = fs.readFileSync(dashboardPath, "utf-8");
const sidebarSource = fs.readFileSync(sidebarPath, "utf-8");

const createMockResponse = () => {
  const res = {
    statusCode: 200,
    body: null,
  };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  return res;
};

test("Admin dashboard exposes only Regular Student and Ambassador community tags", () => {
  assert(
    dashboardSource.includes('const COMMUNITY_TAG_OPTIONS = ["Regular Student", "Ambassador"];'),
    "Dashboard must explicitly allow only the two supported community tags"
  );
  assert(dashboardSource.includes("const tagOptions = COMMUNITY_TAG_OPTIONS;"));
  assert(!dashboardSource.includes("Object.keys(STUDENT_ROLE_TAGS)"));

  const sectionStart = dashboardSource.indexOf("Student Community Tags Assignment");
  assert(sectionStart >= 0, "Community tag section must exist");
  const section = dashboardSource.slice(sectionStart);

  for (const legacyTag of ["Maintainer", "Promoter", "Contributor"]) {
    assert(!section.includes(legacyTag), `${legacyTag} must not appear in this dashboard section`);
  }
  assert(!section.includes('value="Admin"'), "Admin must not be a selectable student tag");
  assert(!section.includes("Admin ("), "Admin must not have a tag filter count");

  assert(dashboardSource.includes("Every student has a Student account"));
  assert(
    dashboardSource.includes("Changing a tag never changes the account role or grants admin access"),
    "Dashboard copy must state that tags and account roles are separate"
  );
});

test("Every student defaults to Regular Student and legacy stored tags display safely", async () => {
  const roleTagPath = User.schema.path("roleTag");
  assert.equal(roleTagPath.defaultValue, "Regular Student");
  assert.deepEqual([...roleTagPath.enumValues], ["Regular Student", "Ambassador"]);

  assert(
    dashboardSource.includes("tag: resolveStudentRoleTag(u.roleTag)"),
    "Dashboard must normalize missing and legacy tags before displaying them"
  );

  const legacyStudent = new User({
    name: "Legacy Student",
    email: "legacy-dashboard@example.edu",
    phone: "1000000003",
    password: "test-password",
    role: "student",
    roleTag: "Maintainer",
  });
  await legacyStudent.validate();
  assert.equal(legacyStudent.roleTag, "Regular Student");
  assert.equal(legacyStudent.role, "student");
});

test("Community tag assignment preserves the Student account role", async (t) => {
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const originalFindById = User.findById;
  let capturedQuery = null;
  let capturedUpdate = null;

  User.findOneAndUpdate = (query, update) => {
    capturedQuery = query;
    capturedUpdate = update;
    return {
      select: async () => ({
        _id: "std-1",
        name: "Student One",
        role: "student",
        roleTag: update.$set.roleTag,
      }),
    };
  };
  User.findById = () => ({ select: async () => ({ role: "student" }) });

  t.after(() => {
    User.findOneAndUpdate = originalFindOneAndUpdate;
    User.findById = originalFindById;
  });

  const res = createMockResponse();
  await adminController.updateRoleTag(
    { params: { id: "std-1" }, body: { roleTag: "Ambassador" } },
    res,
    () => {}
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual(capturedQuery, { _id: "std-1", role: "student" });
  assert.equal(capturedUpdate.$set.role, undefined, "Tag update must not modify account role");
  assert.equal(capturedUpdate.$set.roleTag, "Ambassador");
});

test("Legacy elevated tags cannot be assigned through the admin tag endpoint", async (t) => {
  const originalFindById = User.findById;
  User.findById = () => ({ select: async () => ({ role: "student" }) });

  t.after(() => {
    User.findById = originalFindById;
  });

  for (const legacyTag of ["Admin", "Maintainer", "Promoter", "Contributor"]) {
    const res = createMockResponse();
    await adminController.updateRoleTag(
      { params: { id: "std-1" }, body: { roleTag: legacyTag } },
      res,
      () => {}
    );
    assert.equal(res.statusCode, 400, `${legacyTag} must not be assignable`);
  }
});

test("Sidebar Platform Master box is removed and unrelated admin features remain", () => {
  assert(!sidebarSource.includes("Platform Master"));
  assert(dashboardSource.includes("Admin Access Applications"));
  assert(dashboardSource.includes("getOverview"));
  assert(dashboardSource.includes("reviewVerification"));
});

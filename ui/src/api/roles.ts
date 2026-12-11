import { DEMO } from "@/demo";
import type { Department } from "./types";

/**
 * Role -> department it works in. Copied from ROLES in nabd/shared/catalog.py:
 * GET /catalog does not expose this mapping. Keep the two in step.
 * "governance" roles are read-only and work on no single department node,
 * so the login page lets them in anywhere.
 */
export const ROLE_DEPARTMENT: Record<string, Department | "governance" | "*"> = {
  admission_officer: "admission",
  er_nurse: "admission",
  er_physician: "admission",
  ward_nurse: "ward",
  ward_physician: "ward",
  lab_technician: "lab",
  lab_biologist: "lab",
  pharmacist: "pharmacy",
  surgeon: "surgery",
  or_coordinator: "surgery",
  radiographer: "radiology",
  radiologist: "radiology",
  midwife: "maternity",
  obstetrician: "maternity",
  privacy_officer: "governance",
  hospital_manager: "governance",
  gateway: "*",
};

const DEFAULT_ROLE_DEPARTMENT = { ...ROLE_DEPARTMENT };
/** Each hospital may place roles differently (organisation.roles): the node's catalog says where. */
export function setRoleDepartments(map: Record<string, string> | undefined) {
  for (const k of Object.keys(ROLE_DEPARTMENT)) delete ROLE_DEPARTMENT[k];
  Object.assign(ROLE_DEPARTMENT, DEFAULT_ROLE_DEPARTMENT, map ?? {});
}

/** Department whose PC this role must use, or null if it may use this one. */
export function wrongDepartment(role: string, here: Department): Department | null {
  const home = ROLE_DEPARTMENT[role];
  if (!home || home === "*" || home === "governance" || home === here) return null;
  return home;
}

/** Synthetic demo accounts of CHU A (fixtures/users.json), password "nabd-demo". */
export const DEMO_PASSWORD = "nabd-demo";
export const DEMO_USERS: { id: string; name: string; role: string }[] = [
  { id: "H-A-admission_officer", name: "Amina", role: "admission_officer" },
  { id: "H-A-er_nurse", name: "Yacine", role: "er_nurse" },
  { id: "H-A-er_physician", name: "Dr Kamel", role: "er_physician" },
  { id: "H-A-ward_nurse", name: "Sara", role: "ward_nurse" },
  { id: "H-A-ward_physician", name: "Dr Leila", role: "ward_physician" },
  { id: "H-A-lab_technician", name: "Mourad", role: "lab_technician" },
  { id: "H-A-lab_biologist", name: "Dr Nadia", role: "lab_biologist" },
  { id: "H-A-pharmacist", name: "Rachid", role: "pharmacist" },
  { id: "H-A-surgeon", name: "Dr Farid", role: "surgeon" },
  { id: "H-A-or_coordinator", name: "Hana", role: "or_coordinator" },
  { id: "H-A-radiographer", name: "Bilal", role: "radiographer" },
  { id: "H-A-radiologist", name: "Dr Souad", role: "radiologist" },
  { id: "H-A-midwife", name: "Fatima", role: "midwife" },
  { id: "H-A-obstetrician", name: "Dr Leila", role: "obstetrician" },
  { id: "H-A-hospital_manager", name: "Mourad", role: "hospital_manager" },
];

/** First screen after sign-in: governance roles have no worklist of their own. */
export const homeFor = (role: string | undefined) =>
  role === "privacy_officer" ? "/review/" : role === "hospital_manager" ? "/report/" : "/home/";

/** The hospital manager profile includes the network operations screens. */
export const canUseTechnicalTools = (role: string | undefined) => role === "hospital_manager";

export type Tool = "audit" | "members" | "mission" | "demo";
/** Who opens each operations screen. The audit log shows who read which record, so it stays with
 *  the people who answer for that; enrollment votes concern admission and privacy too. */
const TOOL_ROLES: Record<Tool, string[]> = {
  audit: ["hospital_manager", "privacy_officer"],
  members: ["hospital_manager", "admission_officer", "privacy_officer"],
  mission: ["hospital_manager"],
  demo: ["hospital_manager"],
};
/** In a demo build, anyone may drive the failure scenarios, so a presenter can stay on a clinician's account. */
export const canOpenTool = (tool: Tool, role: string | undefined) =>
  !!role && (TOOL_ROLES[tool].includes(role) || (DEMO && (tool === "mission" || tool === "demo")));

/** Clinicians who publish shared records, and so choose between two versions of one (gateway PUBLISHERS). */
export const PUBLISHERS = new Set(["er_physician", "ward_physician", "surgeon", "obstetrician", "lab_biologist", "radiologist"]);

import { Router } from "express";
import {
  createOrg,
  getAllDepts,
  getAllOrgs,
  getOrgUsers,
  getOrgDetails,
} from "../controllers/organisationController.js";
import { getOrgsPaginated, getOrgDevicesPaginated, getOrgUsersPaginated } from "../controllers/paginatedListController.js";
import { updateOrg, deleteOrg } from "../controllers/manageController.js";
import { verifyUser } from "../middlewares/authMiddleware.js";

const router = Router();

router.get("/all", verifyUser, getAllOrgs);
router.get("/paginated", verifyUser, getOrgsPaginated);
router.route("/create-orgs").post(verifyUser, createOrg);
router.route("/getAllDepartment").get(verifyUser, getAllDepts);
router.get("/:orgId/details", verifyUser, getOrgDetails);
router.get("/:orgId/users", verifyUser, getOrgUsers);
router.get("/:orgId/devices-paginated", verifyUser, getOrgDevicesPaginated);
router.get("/:orgId/users-paginated", verifyUser, getOrgUsersPaginated);
router.patch("/:orgId", verifyUser, updateOrg);
router.delete("/:orgId", verifyUser, deleteOrg);

export default router;  

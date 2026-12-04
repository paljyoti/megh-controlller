import { Router } from "express";
import {
  getTopology,
  refreshTopology,
  getDeviceMacTable,
  getTopologyOverview,
  getNetworkTopology,
  getPortEndpoints,
} from "../controllers/topologyController.js";
import { verifyUser, requireRole } from "../middlewares/authMiddleware.js";

// Mounted at /api/v1/topology (see index.ts).
const router = Router();

router.use(verifyUser);

router.get("/", getTopology);
// Organization / location views. Read the database only, never send a command to a switch;
// device access is enforced inside the service from the same scope rule as the routes above.
router.get("/overview", getTopologyOverview);
router.get("/network", getNetworkTopology);
router.get("/device/:id/endpoints", getPortEndpoints);
// Refresh sends a (read-only) command to the switches, so keep it to operators.
router.post("/refresh", requireRole("SUPERADMIN", "ADMIN"), refreshTopology);
router.get("/device/:id/mac-table", getDeviceMacTable);

export default router;

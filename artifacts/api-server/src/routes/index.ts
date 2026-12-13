import { Router, type IRouter } from "express";
import healthRouter from "./health";
import chartsRouter from "./charts";
import scoresRouter from "./scores";
import missionRouter from "./mission";
import manageRouter from "./manage";

const router: IRouter = Router();

router.use(healthRouter);
router.use(chartsRouter);
router.use(scoresRouter);
router.use(missionRouter);
router.use(manageRouter);

export default router;

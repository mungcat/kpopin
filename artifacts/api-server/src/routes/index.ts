import { Router, type IRouter } from "express";
import healthRouter from "./health";
import chartsRouter from "./charts";

const router: IRouter = Router();

router.use(healthRouter);
router.use(chartsRouter);

export default router;

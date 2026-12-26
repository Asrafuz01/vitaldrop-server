import { Request, Response, Router } from 'express';
import {
  BD_DISTRICTS,
  BD_UPAZILAS,
  BLOOD_GROUPS,
  getUpazilasByDistrictName,
} from '../../data/bd-geo.js';

const router = Router();

// Public: list all 64 Bangladesh districts and supported blood groups
router.get('/districts', (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: {
      districts: BD_DISTRICTS,
      bloodGroups: BLOOD_GROUPS,
      totalDistricts: BD_DISTRICTS.length,
      totalUpazilas: BD_UPAZILAS.length,
    },
  });
});

// Public: list upazilas filtered by district name (or all 497 if omitted)
router.get('/upazilas', (req: Request, res: Response) => {
  const district = typeof req.query.district === 'string' ? req.query.district.trim() : '';
  const data = district ? getUpazilasByDistrictName(district) : BD_UPAZILAS;
  res.json({ success: true, data, total: data.length });
});

export const geoRoutes = router;

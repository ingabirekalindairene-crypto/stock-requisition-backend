const express = require('express');
const router = express.Router();
const {
  getAllRequests,
  getRequest,
  createRequest,
  updateRequestStatus,
  updateRequest,
  deleteRequest,
  getReports,
} = require('../controllers/requestController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);

router.get('/reports', authorize('admin', 'accountant'), getReports);
router.get('/', getAllRequests);
router.post('/', authorize('employee', 'admin'), createRequest);
router.get('/:id', getRequest);
router.put('/:id', updateRequest);
router.put('/:id/status', authorize('admin', 'accountant'), updateRequestStatus);
router.delete('/:id', deleteRequest);

module.exports = router;

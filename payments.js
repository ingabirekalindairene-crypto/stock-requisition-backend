const express = require('express');
const router = express.Router();
const { createPayment, getAllPayments, getPayment, getReceipt } = require('../controllers/paymentController');
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');

router.use(protect);

router.get('/', authorize('admin', 'accountant'), getAllPayments);
router.post('/', authorize('admin', 'accountant'), upload.single('receipt'), createPayment);
router.get('/:id', getPayment);
router.get('/:id/receipt', getReceipt);

module.exports = router;

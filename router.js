import express from 'express';
import * as controller from './controller.js';

const router = express.Router();

router.use((req, res, next) => {
    res.locals.message = req.session.message;
    delete req.session.message;
    next();
});

function customer(req, res, next) {
	if (!req.session.user) return res.redirect('/login');
	if (req.session.user.role !== 'customer') return res.redirect('/employee');
	next();
}

function employee(req, res, next) {
	if (!req.session.user) return res.redirect('/employee/login');
	if (req.session.user.role !== 'employee') return res.redirect('/products');
	if (req.session.user.must_change_password) return res.redirect('/password');
	next();
}

router.post('/logout', controller.postLogout);
router.get('/password', controller.getPassword);
router.post('/password', controller.postPassword);

router.get('/employee', employee, controller.getEmployee);
router.post('/employee/update', employee, controller.updateProduct);

// Employees have a separate main page.
router.use((req, res, next) => {
	if (req.session.user?.role === 'employee') return res.redirect('/employee');
	next();
});

router.get(['/', '/products'], controller.getProducts);
router.get(['/login', '/employee/login'], controller.getLogin);
router.post(['/login', '/employee/login'], controller.postLogin);
router.get('/register', controller.getRegister);
router.post('/register', controller.postRegister);

router.get('/cart', customer, controller.getCart);
router.post('/cart/add', customer, controller.addItem);
router.post('/cart/update', customer, controller.updateItem);
router.post('/cart/remove', customer, controller.removeItem);
router.post('/checkout', customer, controller.checkout);
router.get('/orders', customer, controller.getOrders);

export default router;

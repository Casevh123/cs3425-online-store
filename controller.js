import * as db from './db.js';

function message(req, res, url, text, error = false) {
	req.session.message = { text, error };
	res.redirect(url);
}

export function getRegister(req, res) {
	res.render('register');
}

export async function postRegister(req, res) {
	const customer = req.body;
	for (const field of ['username', 'email', 'first_name', 'last_name', 'shipping_address']) {
		if (typeof customer[field] !== 'string' || !customer[field].trim()) {
			return message(req, res, '/register', 'Please fill in every field.', true);
		}
		customer[field] = customer[field].trim();
	}
	if (!customer.password || customer.password !== customer.confirm) {
		return message(req, res, '/register', 'Enter matching passwords.', true);
	}
	try {
		await db.register(customer);
	} catch (error) {
		if (error.code === 'ER_DUP_ENTRY') {
			return message(req, res, '/register', 'That username or email is already in use.', true);
		}
		throw error;
	}
	message(req, res, '/login', 'Account created. You can log in now.');
}

export function getLogin(req, res) {
	res.render('login', { employee: req.path === '/employee/login' });
}

export async function postLogin(req, res) {
	const role = req.path === '/employee/login' ? 'employee' : 'customer';
	const { username, password } = req.body;
	const user = username && password && await db.login(username.trim(), password, role);
	if (!user) return message(req, res, req.path, 'Incorrect username or password.', true);

	user.role = role;
	req.session.user = user;
	if (user.must_change_password) return res.redirect('/password');
	res.redirect(role === 'employee' ? '/employee' : '/products');
}

export function postLogout(req, res, next) {
	req.session.destroy((error) => {
		if (error) return next(error);
		res.clearCookie('connect.sid');
		res.redirect('/');
	});
}

export function getPassword(req, res) {
	if (!req.session.user) return res.redirect('/login');
	res.render('password');
}

export async function postPassword(req, res) {
	const user = req.session.user;
	if (!user) return res.redirect('/login');
	const { oldPassword, newPassword, confirm } = req.body;
	if (!newPassword || newPassword !== confirm || newPassword === oldPassword) {
		return message(req, res, '/password', 'Choose a different password and enter it twice.', true);
	}
	if (!oldPassword || !await db.changePassword(user, oldPassword, newPassword)) {
		return message(req, res, '/password', 'Incorrect current password.', true);
	}
	user.must_change_password = false;
	message(req, res, user.role === 'employee' ? '/employee' : '/products', 'Password changed.');
}

export async function getProducts(req, res) {
	const categories = await db.getCategories();
	const selectedCategory = req.query.category;
	let products = [];
	if (typeof selectedCategory === 'string') {
		products = await db.getProductsByCategory(selectedCategory);
	}
	res.render('products', { categories, products, selectedCategory });
}

function validQuantity(value) {
	return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 2147483647;
}

export async function getCart(req, res) {
	const items = await db.getCart(req.session.user.ID);
	let total = 0;
	for (const item of items) total += Number(item.subtotal);
	res.render('cart', { items, total });
}

export async function addItem(req, res) {
	const { product, quantity, category } = req.body;
	const url = '/products?category=' + encodeURIComponent(category);
	if (!validQuantity(quantity)) return message(req, res, url, 'Enter a positive whole quantity.', true);
	const added = await db.addItem(req.session.user.ID, product, Number(quantity));
	if (!added) return message(req, res, url, 'This product is no longer available.', true);
	message(req, res, url, 'Added to your cart.');
}

export async function updateItem(req, res) {
	const { product, quantity } = req.body;
	if (!validQuantity(quantity)) return message(req, res, '/cart', 'Enter a positive whole quantity.', true);
	await db.updateItem(req.session.user.ID, product, Number(quantity));
	message(req, res, '/cart', 'Quantity updated.');
}

export async function removeItem(req, res) {
	await db.removeItem(req.session.user.ID, req.body.product);
	message(req, res, '/cart', 'Item removed.');
}

export async function checkout(req, res) {
	try {
		const result = await db.checkout(req.session.user.ID);
		if (result.unavailable != null) {
			return message(req, res, '/cart', 'Checkout failed. Update or remove the unavailable items below.', true);
		}
		message(req, res, '/orders', 'Order #' + result.orderID + ' placed successfully.');
	} catch (error) {
		if (error.sqlMessage === 'Shopping cart is empty') {
			return message(req, res, '/cart', 'Your cart is empty.', true);
		}
		throw error;
	}
}

export async function getOrders(req, res) {
	const orders = await db.getOrders(req.session.user.ID);
	res.render('orders', { orders });
}

export async function getEmployee(req, res) {
	const products = await db.getProducts();
	const product = products.find(p => p.ID === Number(req.query.product));
	let history = [];
	if (product) history = await db.getHistory(product.ID);
	res.render('employee', { products, product, history });
}

export async function updateProduct(req, res) {
	const { product, price, stock } = req.body;
	const url = '/employee?product=' + encodeURIComponent(product);
	if (stock !== undefined && (stock === '0' || validQuantity(stock))) {
		await db.updateProduct(product, req.session.user.ID, null, Number(stock));
		message(req, res, url, 'Stock updated.');
	} else if (price !== undefined && /^\d{1,8}(\.\d{1,2})?$/.test(price)) {
		await db.updateProduct(product, req.session.user.ID, price, null);
		message(req, res, url, 'Price updated.');
	} else {
		message(req, res, url, 'Enter a valid stock quantity or price.', true);
	}
}

import mysql from 'mysql2/promise';

// check for missing environment variables
const missingConfiguration = ['USERNAME', 'PASSWORD']
  .filter((name) => !process.env[name]);

if (missingConfiguration.length > 0) {
  throw new Error(
    `Missing database configuration: ${missingConfiguration.join(', ')}. ` +
    'Copy .env.example to .env and provide your classdb credentials.'
  );
}

// create and export reusable database connection
let pool;
try {
  pool = mysql.createPool({
    host: 'classdb.it.mtu.edu',
    database: process.env.USERNAME,
    user: process.env.USERNAME,
    password: process.env.PASSWORD,
    connectionLimit: 3,
    waitForConnections: true,
  });
} catch (err) {
  console.error('Unable to connect to the database.');
  console.error('Check USERNAME and PASSWORD in .env, then try again.\n');
  console.error(`Database error: ${err.message}`);
  process.exitCode = 1;
  throw new Error('Database startup failed.');
}

pool.on('error', (err) => {
  console.error('Database pool error:', err);
});

pool.on('connection', (conn) => {
  conn.on('error', (err) => {
    console.error('Database connection error:', err);
  });
});

export default pool;

export async function register(customer) {
  const { username, email, password, first_name, last_name, shipping_address } = customer;
  await pool.execute(
    `INSERT INTO store_Customer (username, email, password, first_name, last_name, shipping_address)
     VALUES (?, ?, SHA2(?, 256), ?, ?, ?)`,
    [username, email, password, first_name, last_name, shipping_address]
  );
}

export async function login(username, password, role) {
  let sql = `SELECT ID, username FROM store_Customer
             WHERE username = ? AND password = SHA2(?, 256)`;
  if (role === 'employee') {
    sql = `SELECT ID, username, must_change_password FROM store_Employee
           WHERE username = ? AND password = SHA2(?, 256)`;
  }
  const [rows] = await pool.execute(sql, [username, password]);
  return rows[0];
}

export async function changePassword(user, oldPassword, newPassword) {
  let sql = `UPDATE store_Customer SET password = SHA2(?, 256)
             WHERE ID = ? AND password = SHA2(?, 256)`;
  if (user.role === 'employee') {
    sql = `UPDATE store_Employee SET password = SHA2(?, 256), must_change_password = 0
           WHERE ID = ? AND password = SHA2(?, 256)`;
  }
  const [result] = await pool.execute(sql, [newPassword, user.ID, oldPassword]);
  return result.affectedRows === 1;
}

export async function getCategories() {
  const [rows] = await pool.execute('SELECT name FROM store_Category ORDER BY name');
  return rows;
}

export async function getProductsByCategory(category) {
  const [rows] = await pool.execute(
    `SELECT ID, name, description, price, stock FROM store_Product
     WHERE category = ? AND is_discontinued = 0 ORDER BY name`, [category]
  );
  return rows;
}

export async function addItem(customer, product, quantity) {
  const [rows] = await pool.execute(
    'SELECT ID FROM store_Product WHERE ID = ? AND is_discontinued = 0', [product]
  );
  if (!rows.length) return 0;

  const [result] = await pool.execute(
    `INSERT INTO store_in_cart (customer, product, quantity) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE quantity = quantity + ?`,
    [customer, product, quantity, quantity]
  );
  return result.affectedRows;
}

export async function getCart(customer) {
  const [rows] = await pool.execute(
    `SELECT p.ID, p.name, p.price, p.stock, p.is_discontinued, c.quantity,
            p.price * c.quantity AS subtotal
     FROM store_in_cart c JOIN store_Product p ON c.product = p.ID
     WHERE c.customer = ? ORDER BY p.name`, [customer]
  );
  return rows;
}

export async function updateItem(customer, product, quantity) {
  await pool.execute('UPDATE store_in_cart SET quantity = ? WHERE customer = ? AND product = ?',
    [quantity, customer, product]);
}

export async function removeItem(customer, product) {
  await pool.execute('DELETE FROM store_in_cart WHERE customer = ? AND product = ?',
    [customer, product]);
}

export async function checkout(customer) {
  // The procedure's output variables belong to the connection that called it.
  const connection = await pool.getConnection();
  try {
    await connection.execute('CALL checkout(?, @order_id, @unavailable)', [customer]);
    const [rows] = await connection.query('SELECT @order_id AS orderID, @unavailable AS unavailable');
    return rows[0];
  } finally {
    connection.release();
  }
}

export async function getOrders(customer) {
  const [orders] = await pool.execute(
    `SELECT ID, CAST(date AS CHAR) AS orderTime, status, total
     FROM store_Order WHERE customer = ? ORDER BY date DESC, ID DESC`, [customer]
  );
  for (const order of orders) {
    const [items] = await pool.execute(
      `SELECT p.ID, p.name, i.price, i.quantity
       FROM store_item_of i JOIN store_Product p ON p.ID = i.product
       WHERE i.\`order\` = ? ORDER BY p.name`, [order.ID]
    );
    order.items = items;
  }
  return orders;
}

export async function getProducts() {
  const [rows] = await pool.execute(
    'SELECT ID, name, price, stock, suggested_stock, is_discontinued FROM store_Product ORDER BY name'
  );
  return rows;
}

export async function updateProduct(product, employee, price, stock) {
  await pool.execute('CALL update_product(?, ?, ?, ?, NULL)', [product, employee, price, stock]);
}

export async function getHistory(product) {
  const [rows] = await pool.execute(
    `SELECT CAST(h.timestamp AS CHAR) AS changed, e.username, h.\`order\` AS orderID,
            h.old_stock, h.new_stock, h.old_price, h.new_price,
            ROUND(100 * (h.new_price - h.old_price) / NULLIF(h.old_price, 0), 2) AS percentChange
     FROM store_Product_History h LEFT JOIN store_Employee e ON h.employee = e.ID
     WHERE h.product = ? ORDER BY h.timestamp DESC, h.ID DESC`, [product]
  );
  return rows;
}

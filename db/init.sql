CREATE TABLE IF NOT EXISTS ventas (
  id SERIAL PRIMARY KEY,
  fecha DATE NOT NULL,
  monto NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS pedidos (
  id SERIAL PRIMARY KEY,
  cliente TEXT NOT NULL,
  monto NUMERIC(12,2) NOT NULL,
  estado TEXT NOT NULL DEFAULT 'CREADO',
  creado_en TIMESTAMP NOT NULL DEFAULT now()
);

-- Datos de prueba
INSERT INTO ventas (fecha, monto)
SELECT CURRENT_DATE - g, (random()*200+50)::numeric(12,2)
FROM generate_series(0, 60) g;

INSERT INTO pedidos (cliente, monto, estado)
VALUES ('ACME', 120.00, 'EN_PROCESO'), ('Wayne', 300.00, 'ENTREGADO');

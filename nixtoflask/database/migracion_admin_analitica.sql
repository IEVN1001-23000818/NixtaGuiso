
USE nixtaguiso;

-- =========================================================
-- 1. CAMPAÑAS DE MARKETING
-- =========================================================

CREATE TABLE IF NOT EXISTS campanas_mercadeo (
    id_campana INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(150) NOT NULL,
    canal ENUM(
        'meta_ads',
        'google_ads',
        'lead_ads_b2b',
        'promocion',
        'otro'
    ) NOT NULL,
    descripcion TEXT NULL,
    fecha_inicio DATE NULL,
    fecha_fin DATE NULL,
    presupuesto DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    activa BOOLEAN NOT NULL DEFAULT TRUE,
    fecha_creacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_campana_presupuesto CHECK (presupuesto >= 0),
    INDEX idx_campana_canal (canal),
    INDEX idx_campana_fechas (fecha_inicio, fecha_fin)
) ENGINE=InnoDB;

-- =========================================================
-- 2. RELACIONAR GASTOS CON CAMPAÑAS
-- Los gastos anteriores conservan sus datos.
-- =========================================================

ALTER TABLE gastos_mercadeo
    ADD COLUMN id_campana INT NULL;

ALTER TABLE gastos_mercadeo
    ADD CONSTRAINT fk_gastos_campana
    FOREIGN KEY (id_campana)
    REFERENCES campanas_mercadeo(id_campana)
    ON DELETE SET NULL;

-- =========================================================
-- 3. ATRIBUCIÓN DEL ORIGEN DE REGISTRO
-- Permite conocer cómo llegó un nuevo usuario.
-- Los registros existentes quedan en NULL.
-- =========================================================

ALTER TABLE usuarios
    ADD COLUMN canal_origen VARCHAR(50) NULL,
    ADD COLUMN id_campana_origen INT NULL;

ALTER TABLE usuarios
    ADD CONSTRAINT fk_usuario_campana_origen
    FOREIGN KEY (id_campana_origen)
    REFERENCES campanas_mercadeo(id_campana)
    ON DELETE SET NULL;

CREATE INDEX idx_usuarios_canal_origen
    ON usuarios(canal_origen);

-- =========================================================
-- 4. REGISTRO DE PRECIOS DE LA COMPETENCIA
-- =========================================================

CREATE TABLE IF NOT EXISTS competencia_precios (
    id_registro INT AUTO_INCREMENT PRIMARY KEY,
    competidor VARCHAR(150) NOT NULL,
    producto_comparable VARCHAR(150) NOT NULL,
    precio DECIMAL(10,2) NOT NULL,
    cantidad_kg DECIMAL(10,3) NOT NULL DEFAULT 1.000,
    precio_por_kg DECIMAL(10,2)
        GENERATED ALWAYS AS (precio / cantidad_kg) STORED,
    fecha_observacion DATE NOT NULL,
    fuente VARCHAR(255) NULL,
    observaciones TEXT NULL,
    fecha_registro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_competencia_precio CHECK (precio >= 0),
    CONSTRAINT ck_competencia_kg CHECK (cantidad_kg > 0),
    INDEX idx_competencia_fecha (fecha_observacion),
    INDEX idx_competencia_nombre (competidor)
) ENGINE=InnoDB;

-- =========================================================
-- 5. CALENDARIO ADMINISTRATIVO
-- Independiente de las programaciones de pedidos.
-- =========================================================

CREATE TABLE IF NOT EXISTS calendario_admin (
    id_actividad INT AUTO_INCREMENT PRIMARY KEY,
    titulo VARCHAR(150) NOT NULL,
    descripcion TEXT NULL,
    categoria VARCHAR(60) NOT NULL,
    fecha_inicio DATETIME NOT NULL,
    fecha_fin DATETIME NULL,
    responsable VARCHAR(120) NULL,
    estado ENUM(
        'pendiente',
        'en_proceso',
        'completada',
        'cancelada'
    ) NOT NULL DEFAULT 'pendiente',
    porcentaje_cumplimiento TINYINT UNSIGNED NOT NULL DEFAULT 0,
    observaciones TEXT NULL,
    fecha_creacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_calendario_cumplimiento
        CHECK (porcentaje_cumplimiento <= 100),
    INDEX idx_calendario_fecha (fecha_inicio),
    INDEX idx_calendario_estado (estado)
) ENGINE=InnoDB;

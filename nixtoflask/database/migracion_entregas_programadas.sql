CREATE TABLE IF NOT EXISTS entregas_programadas (
    id_entrega INT AUTO_INCREMENT PRIMARY KEY,
    id_programacion INT NOT NULL,
    fecha_entrega DATE NOT NULL,
    estado ENUM('pendiente', 'pagada') NOT NULL DEFAULT 'pendiente',
    total DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    id_pedido INT NULL,
    fecha_pago DATETIME NULL,

    CONSTRAINT fk_entrega_programacion
        FOREIGN KEY (id_programacion)
        REFERENCES programaciones(id_programacion)
        ON DELETE CASCADE,

    CONSTRAINT fk_entrega_pedido
        FOREIGN KEY (id_pedido)
        REFERENCES pedidos(id_pedido),

    CONSTRAINT uq_programacion_fecha
        UNIQUE (id_programacion, fecha_entrega)
) ENGINE=InnoDB;
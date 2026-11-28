USE nixtaguiso;

-- Relaciona cada pedido con la campaña de origen del cliente.
ALTER TABLE pedidos
    ADD COLUMN id_campana_atribucion INT NULL;

ALTER TABLE pedidos
    ADD CONSTRAINT fk_pedido_campana_atribucion
    FOREIGN KEY (id_campana_atribucion)
    REFERENCES campanas_mercadeo(id_campana)
    ON DELETE SET NULL;

CREATE INDEX idx_pedidos_campana_atribucion
    ON pedidos(id_campana_atribucion);
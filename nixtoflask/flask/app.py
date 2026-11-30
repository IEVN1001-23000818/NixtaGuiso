import os

from flask import Flask, jsonify, send_from_directory
from flask_cors import CORS

from database import mysql

from blueprints.auth.routes import auth_bp
from blueprints.catalogo.routes import catalogo_bp
from blueprints.pedidos.routes import pedidos_bp
from blueprints.perfil.routes import perfil_bp
from blueprints.programaciones.routes import programaciones_bp
from blueprints.admin_productos.routes import admin_productos_bp
from blueprints.admin_clientes.routes import admin_clientes_bp
from blueprints.admin_despacho.routes import admin_despacho_bp
from blueprints.admin_inventario.routes import admin_inventario_bp
from blueprints.admin_dashboard.routes import admin_dashboard_bp
from blueprints.pantallas.routes import pantallas_bp
from blueprints.admin_extra.routes import admin_extra_bp
from blueprints.admin_analitica.routes import admin_analitica_bp

# Configuración local o de producción
try:
    from config import config
except ImportError:
    config = None

app = Flask(__name__)

if os.getenv("APP_ENV") == "production":
    app.config.from_mapping({
        "MYSQL_HOST": os.environ["MYSQL_HOST"],
        "MYSQL_USER": os.environ["MYSQL_USER"],
        "MYSQL_PASSWORD": os.environ["MYSQL_PASSWORD"],
        "MYSQL_DB": os.environ["MYSQL_DB"],
        "MYSQL_PORT": int(os.getenv("MYSQL_PORT", "3306")),
        "MYSQL_CHARSET": "utf8mb4",
        "MYSQL_CURSORCLASS": "DictCursor",
        "SECRET_KEY": os.environ["SECRET_KEY"],
        "UPLOAD_FOLDER": os.getenv("UPLOAD_FOLDER", "uploads"),
        "MAX_CONTENT_LENGTH": 5 * 1024 * 1024,
        "SESSION_COOKIE_SAMESITE": "None",
        "SESSION_COOKIE_SECURE": True,
        "SESSION_COOKIE_HTTPONLY": True,
        "PERMANENT_SESSION_LIFETIME": 60 * 60 * 24 * 7,
    })
    app.config["MYSQL_CUSTOM_OPTIONS"] = {
    "ssl_mode": "VERIFY_IDENTITY",
    "ssl": {
        "ca": os.path.join(app.root_path, "isrgrootx1.pem")
    }
}
else:
    if config is None:
        raise RuntimeError("No se encontró config.py para el entorno local.")
    app.config.from_mapping(config["development"])

app.json.ensure_ascii = False

mysql.init_app(app)

# CORS: desarrollo local y dominio público configurado en Render
origenes = [
    "http://localhost:4200",
    "http://localhost:8080"
]

origen_publico = os.getenv("FRONTEND_ORIGIN")
if origen_publico:
    origenes.append(origen_publico.rstrip("/"))

CORS(app, origins=origenes, supports_credentials=True)

# REGISTRAR BLUEPRINTS
app.register_blueprint(auth_bp)
app.register_blueprint(catalogo_bp)
app.register_blueprint(pedidos_bp)
app.register_blueprint(perfil_bp)
app.register_blueprint(programaciones_bp)
app.register_blueprint(admin_productos_bp)
app.register_blueprint(admin_clientes_bp)
app.register_blueprint(admin_despacho_bp)
app.register_blueprint(admin_inventario_bp)
app.register_blueprint(admin_dashboard_bp)
app.register_blueprint(pantallas_bp)
app.register_blueprint(admin_extra_bp)
app.register_blueprint(admin_analitica_bp)


# FOTOS DE PRODUCTOS (públicas, para mostrarlas en el catálogo)
# Los comprobantes de pago NO se publican aquí.
@app.route('/uploads/productos/<path:archivo>')
def foto_producto(archivo):
    carpeta = os.path.join(app.root_path, app.config['UPLOAD_FOLDER'], 'productos')
    return send_from_directory(carpeta, archivo)


@app.route('/')
def inicio():
    return "Servidor de NixtaGuiso funcionando"


# RUTA DE PRUEBA: confirma que Flask se conecta a la base nixtaguiso
@app.route('/api/salud', methods=['GET'])
def salud():
    cursor = None

    try:
        cursor = mysql.connection.cursor()

        cursor.execute("""
            SELECT COUNT(*) AS tablas
            FROM information_schema.tables
            WHERE table_schema = DATABASE()
        """)
        tablas = cursor.fetchone()['tablas']

        cursor.execute("SELECT COUNT(*) AS productos FROM productos")
        productos = cursor.fetchone()['productos']

        return jsonify({
            'exito': True,
            'mensaje': 'Flask conectado a MySQL correctamente',
            'base_de_datos': app.config['MYSQL_DB'],
            'tablas': tablas,
            'productos': productos
        }), 200

    except Exception as e:
        print("ERROR DE CONEXION:", str(e))

        return jsonify({
            'exito': False,
            'mensaje': 'No se pudo conectar a MySQL: ' + str(e)
        }), 500

    finally:
        if cursor:
            cursor.close()


# RESPUESTAS DE ERROR EN FORMATO JSON
@app.errorhandler(404)
def no_encontrado(error):
    return jsonify({
        'exito': False,
        'mensaje': 'La ruta solicitada no existe'
    }), 404


@app.errorhandler(405)
def metodo_no_permitido(error):
    return jsonify({
        'exito': False,
        'mensaje': 'Método no permitido para esta ruta'
    }), 405


if __name__ == '__main__':
    app.run(debug=True, port=5000)
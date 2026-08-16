const express = require('express');
const path = require('path');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');

const app = express();
const PORT = process.env.PORT || 3000;

// Security Middleware
app.use(helmet({
    contentSecurityPolicy: false, // Disabling CSP for simplicity with CDNs
}));

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // Limit each IP to 100 requests per windowMs
    message: 'Demasiadas peticiones desde esta IP, por favor intenta más tarde.'
});

app.use('/api/', apiLimiter);
app.use(express.json());

// Servir archivos estáticos (útil para desarrollo local)
app.use(express.static(path.join(process.cwd(), 'public')));

// Definir funciones de lectura/escritura adaptables (KV en prod, archivo local en dev)
let getProjects;
let saveProject;

if (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) {
    // Producción con Upstash Redis (Marketplace de Vercel)
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN,
    });

    getProjects = async () => {
        try {
            const projects = await redis.get('projects');
            return projects || [];
        } catch (error) {
            console.error('Error leyendo de Upstash Redis:', error);
            // Fallback a un array vacío en caso de error de conexión
            return [];
        }
    };

    saveProject = async (newProject) => {
        try {
            const projects = await getProjects();
            projects.push(newProject);
            await redis.set('projects', projects);
            return newProject;
        } catch (error) {
            console.error('Error escribiendo en Upstash Redis:', error);
            throw error;
        }
    };
} else {
    // Desarrollo local con archivo JSON
    const DATA_FILE = path.join(process.cwd(), 'projects.json');

    // Inicializar archivo si no existe
    if (!fs.existsSync(DATA_FILE)) {
        fs.writeFileSync(DATA_FILE, JSON.stringify([]));
    }

    getProjects = async () => {
        const data = fs.readFileSync(DATA_FILE, 'utf8');
        return JSON.parse(data);
    };

    saveProject = async (newProject) => {
        const projects = await getProjects();
        projects.push(newProject);
        fs.writeFileSync(DATA_FILE, JSON.stringify(projects, null, 2));
        return newProject;
    };
}

// Ruta para obtener proyectos
app.get('/api/projects', async (req, res) => {
    try {
        const projects = await getProjects();
        res.json(projects);
    } catch (error) {
        res.status(500).json({ error: 'Error al obtener los proyectos.' });
    }
});

// Ruta para guardar un nuevo proyecto
app.post('/api/projects', async (req, res) => {
    try {
        const newProject = req.body;
        if (!newProject.title || !newProject.category || !newProject.desc) {
            return res.status(400).json({ error: 'Faltan campos requeridos.' });
        }
        const saved = await saveProject(newProject);
        res.status(201).json(saved);
    } catch (error) {
        res.status(500).json({ error: 'Error al guardar el proyecto.' });
    }
});

// Servir la página de inicio para rutas no especificadas (desarrollo local)
app.get('/', (req, res) => {
    res.sendFile(path.join(process.cwd(), 'public', 'index.html'));
});

// Arrancar servidor solo si se ejecuta directamente
if (require.main === module) {
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`\n🚀 Servidor de desarrollo listo!`);
        console.log(`🌐 Puerto: ${PORT}`);
        console.log(`📂 Almacenamiento local activo (projects.json)`);
    });
}

// Exportar la app para que Vercel la maneje como una función Serverless
module.exports = app;

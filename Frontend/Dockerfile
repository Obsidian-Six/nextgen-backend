# Stage 1: Build React App
FROM node:20-alpine AS build

WORKDIR /app

# Copy package configuration files
COPY package*.json ./

# Install all dependencies (dev and prod) to enable compilation
RUN npm ci

# Copy the frontend source files
COPY . .

# Compile the React code to the dist folder
RUN npm run build

# Stage 2: Serve the build output via Nginx
FROM nginx:stable-alpine

# Copy the compiled assets from build stage to Nginx public folder
COPY --from=build /app/dist /usr/share/nginx/html

# Expose port 80 for Traefik routing
EXPOSE 80

# Run Nginx in foreground
CMD ["nginx", "-g", "daemon off;"]

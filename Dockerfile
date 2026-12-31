FROM nginx:alpine
# Files carry no version in their name: the browser must ask again after each deploy.
RUN printf 'add_header Cache-Control no-cache;\ngzip on;\ngzip_types text/css application/javascript application/json;\n' > /etc/nginx/conf.d/game.conf
COPY index.html bosses.html manifest.webmanifest *.css *.js *.png /usr/share/nginx/html/

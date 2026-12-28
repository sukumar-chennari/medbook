#!/bin/sh
# Hands this version of the web app to the Nginx that is running. infra/live.sh starts it.
# /live/rules and /live/html are the folders that Nginx reads.
set -eu
cd /release

# 1. Check the new rules here first. With a mistake we stop now, and the site keeps the old ones.
rm -r /etc/nginx/conf.d/*
mkdir /etc/nginx/conf.d/parts
cp nginx/*.conf /etc/nginx/conf.d/parts/
envsubst '${DOMAIN}' <nginx/site.conf.template >/etc/nginx/conf.d/site.conf
nginx -t -q

# 2. First the files with a new name, and index.html, which points to them, last. The old ones stay:
#    a tab that was opened before the update may still ask for them.
mkdir -p /live/html/assets
cp html/assets/* /live/html/assets/
find html -maxdepth 1 -type f ! -name 'index.html*' -exec cp {} /live/html/ \;
for page in index.html.gz index.html; do
  cp "html/$page" "/live/html/$page.new"
  mv "/live/html/$page.new" "/live/html/$page" # in one step, so nobody ever gets half a page
done
# Copying gave the files of this version a new date. What nobody has published for 30 days can go.
find /live/html/assets -type f -mtime +30 -delete

# 3. The rules. Nginx looks at them when live.sh tells it to.
rm -rf /live/rules/*
cp -r /etc/nginx/conf.d/. /live/rules/
echo "Published the web app for $DOMAIN."

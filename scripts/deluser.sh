#!/bin/bash
EMAIL="$1"
if [ -z "$EMAIL" ]; then
	echo "Usage: bash ~/deluser.sh email"
	exit 1
fi
JS="db.users.deleteOne({email:\"$EMAIL\"})"
docker exec mongo mongo smartfactory --quiet --eval "$JS"

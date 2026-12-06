#!/bin/bash
if [ $# -ne 3 ]; then echo 'Usage: bash ~/adduser.sh "Full Name" email role'; exit 1; fi
case "$3" in
	operator|inspector|manager) ;;
	*) echo "role must be operator, inspector or manager"; exit 1 ;;
esac
KEY=$(grep '^ADMIN_KEY=' ~/smart-factory/backend/.env | cut -d= -f2-)
read -s -p "Password for $2: " PW; echo
BODY=$(printf '{"name":"%s","email":"%s","password":"%s","role":"%s"}' "$1" "$2" "$PW" "$3")
curl -s	-X POST localhost:4000/api/auth/register \
	-H "Content-Type: application/json" \
	-H "x-admin-key: $KEY" \
	-d "$BODY"
echo

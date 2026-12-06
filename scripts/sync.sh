read -s -p "Password: " PW; echo
TOKEN=$(curl -s -X POST	 localhost:4000/api/auth/login -H "Content-Type:application/json" -d "
{\"email\":\"admin01@zazas.com\",\"password\":\"$PW\"}" | grep -o '"token":"[^"]*"' | cut -d'"' -f4)
echo "token length: ${#TOKEN}"
curl -s -X POST localhost:4000/api/sync/retry -H "Authorization: Bearer $TOKEN"
echo

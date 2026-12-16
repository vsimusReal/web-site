$body = @{
    email = "vtmiroshnik@gmail.com"
    password = "TestPassword123"
} | ConvertTo-Json -Compress

$ownerResponse = Invoke-RestMethod `
    -Uri "http://localhost:8080/login" `
    -Method POST `
    -ContentType "application/json" `
    -Body $body

$ownerToken = $ownerResponse.token
$ownerId = $ownerResponse.user.id

$headers = @{
    Authorization = "Bearer $ownerToken"
}


$workspaceId = "d8b231ae-f288-4f99-84d6-2afbcbf497d6"

Invoke-RestMethod `
    -Uri "http://localhost:8080/workspaces/$workspaceId/access-test" `
    -Method GET `
    -Headers $headers
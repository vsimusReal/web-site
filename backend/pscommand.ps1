$body = @{
    name = "My First Workspace"
} | ConvertTo-Json -Compress

$response = Invoke-RestMethod `
    -Uri "http://localhost:8080/login" `
    -Method POST `
    -ContentType "application/json" `
    -Body (@{
        email = "vik73922@gmail.com"
        password = "TestPassword123"
    } | ConvertTo-Json -Compress)

$token = $response.token

$headers = @{
    Authorization = "Bearer $token"
}

Invoke-RestMethod `
    -Uri "http://localhost:8080/workspaces" `
    -Method POST `
    -ContentType "application/json" `
    -Headers $headers `
    -Body $body
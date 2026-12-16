package emailclient

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

type Client struct {
	BaseURL       string
	InternalToken string
	HTTPClient    *http.Client
}

func NewClient(baseURL, internalToken string) *Client {
	return &Client{
		BaseURL:       baseURL,
		InternalToken: internalToken,
		HTTPClient: &http.Client{
			Timeout: 20 * time.Second,
		},
	}
}

type sendEmailRequest struct {
	Email string `json:"email"`
	Code  string `json:"code"`
}

func (c *Client) SendVerificationEmail(email, code string) error {
	body, err := json.Marshal(sendEmailRequest{
		Email: email,
		Code:  code,
	})
	if err != nil {
		return err
	}

	req, err := http.NewRequest(
		http.MethodPost,
		c.BaseURL+"/send-verification-email",
		bytes.NewBuffer(body),
	)
	if err != nil {
		return err
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Token", c.InternalToken)

	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("email service request failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("email service returned status %d", resp.StatusCode)
	}

	return nil
}

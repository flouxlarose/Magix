<?php
    require_once("action/CommonAction.php");

    class SignInAction extends CommonAction {

        public function __construct() {
            parent::__construct(CommonAction::$VISIBILITY_PUBLIC);
        }

        protected function executeAction() {
            $username = trim($_POST["username"] ?? "");
            $password = $_POST["password"] ?? "";

            if ($username === "" || $password === "") {
                $result = "INVALID_USERNAME_PASSWORD";
                return compact("result");
            }

            $data = [];
            $data["username"] = $username;
            $data["password"] = $password;

            $result = parent::callAPI("signin", $data);

            if (is_object($result) && isset($result->key)) {    // verifie si result est un objet et si la key est dans le json result
                // Pour voir les informations retournées : var_dump($result);exit;
                $_SESSION["key"] = $result->key;
                $_SESSION["username"] = $username;
                $_SESSION["visibility"] = self::$VISIBILITY_MEMBER;
                unset($_SESSION["opponent"]);
                $_SESSION["gameSaved"] = false;
                $result = "OK";
            }

            return compact("result");
        }
    }
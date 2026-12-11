<?php
    require_once("action/CommonAction.php");

    class SignOutAction extends CommonAction {

        public function __construct() {
            parent::__construct(CommonAction::$VISIBILITY_MEMBER);
        }

        protected function executeAction() {
            $result = null;

            if(!empty($_SESSION["key"])) {
                $data = [];
                $data["key"] = $_SESSION["key"];
                $result = parent::callAPI("signout", $data);

                if($result === "SIGNED_OUT" || $result === "INVALID_KEY") {
                    // nettoie les données de session tout en conservant visibility à PUBLIC
                    unset($_SESSION["key"], $_SESSION["username"], $_SESSION["opponent"], $_SESSION["gameSaved"]);
                    $_SESSION["visibility"] = self::$VISIBILITY_PUBLIC;
                    $result = "SIGNED_OUT";
                }
            }

            return compact("result");
        }
    }